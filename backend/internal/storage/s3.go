// Package storage keeps video files in any S3-compatible service. It uses only
// the common S3 calls, so moving to another provider is a change of settings.
package storage

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
)

type Config struct {
	Endpoint       string
	PublicEndpoint string // where phones and browsers reach it, if different
	Region         string
	Bucket         string
	AccessKey      string
	SecretKey      string
}

type S3 struct {
	bucket string
	client *s3.Client
	links  *s3.PresignClient
}

type Part struct {
	Number int32
	ETag   string
	Size   int64
}

func New(c Config) *S3 {
	client := func(endpoint string) *s3.Client {
		return s3.New(s3.Options{
			BaseEndpoint: aws.String(endpoint),
			Region:       c.Region,
			UsePathStyle: true,
			Credentials:  credentials.NewStaticCredentialsProvider(c.AccessKey, c.SecretKey, ""),
			// Other providers don't all support the SDK's newer default checksums.
			RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
			ResponseChecksumValidation: aws.ResponseChecksumValidationWhenRequired,
		})
	}
	public := c.PublicEndpoint
	if public == "" {
		public = c.Endpoint
	}
	return &S3{bucket: c.Bucket, client: client(c.Endpoint), links: s3.NewPresignClient(client(public))}
}

// Calls made while somebody waits for an answer give up, retries included, so
// storage that hangs can't take the whole server with it.
const (
	quickCall = 8 * time.Second
	joinCall  = 25 * time.Second
)

func (s *S3) StartUpload(ctx context.Context, key string) (uploadID string, err error) {
	ctx, cancel := context.WithTimeout(ctx, quickCall)
	defer cancel()
	out, err := s.client.CreateMultipartUpload(ctx, &s3.CreateMultipartUploadInput{Bucket: &s.bucket, Key: &key})
	if err != nil {
		return "", err
	}
	return *out.UploadId, nil
}

// AbortUpload drops an upload that will not be used.
func (s *S3) AbortUpload(ctx context.Context, key, uploadID string) error {
	ctx, cancel := context.WithTimeout(ctx, quickCall)
	defer cancel()
	_, err := s.client.AbortMultipartUpload(ctx, &s3.AbortMultipartUploadInput{Bucket: &s.bucket, Key: &key, UploadId: &uploadID})
	return err
}

// PartURL lets its holder upload exactly size bytes as one part, until ttl passes.
func (s *S3) PartURL(ctx context.Context, key, uploadID string, number int32, size int64, ttl time.Duration) (string, error) {
	out, err := s.links.PresignUploadPart(ctx, &s3.UploadPartInput{
		Bucket: &s.bucket, Key: &key, UploadId: &uploadID, PartNumber: &number, ContentLength: &size,
	}, s3.WithPresignExpires(ttl))
	if err != nil {
		return "", err
	}
	return out.URL, nil
}

func (s *S3) Parts(ctx context.Context, key, uploadID string) ([]Part, error) {
	ctx, cancel := context.WithTimeout(ctx, quickCall)
	defer cancel()
	var parts []Part
	pages := s3.NewListPartsPaginator(s.client, &s3.ListPartsInput{Bucket: &s.bucket, Key: &key, UploadId: &uploadID})
	for pages.HasMorePages() {
		page, err := pages.NextPage(ctx)
		if err != nil {
			return nil, err
		}
		for _, p := range page.Parts {
			parts = append(parts, Part{Number: *p.PartNumber, ETag: *p.ETag, Size: *p.Size})
		}
	}
	return parts, nil
}

func (s *S3) FinishUpload(ctx context.Context, key, uploadID string, parts []Part) error {
	ctx, cancel := context.WithTimeout(ctx, joinCall)
	defer cancel()
	done := make([]types.CompletedPart, len(parts))
	for i, p := range parts {
		done[i] = types.CompletedPart{PartNumber: &p.Number, ETag: &p.ETag}
	}
	_, err := s.client.CompleteMultipartUpload(ctx, &s3.CompleteMultipartUploadInput{
		Bucket: &s.bucket, Key: &key, UploadId: &uploadID,
		MultipartUpload: &types.CompletedMultipartUpload{Parts: done},
	})
	return err
}

// Link opens one file to whoever holds it, until ttl passes.
func (s *S3) Link(ctx context.Context, key string, ttl time.Duration) (string, error) {
	out, err := s.links.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: &s.bucket, Key: &key, ResponseCacheControl: aws.String("no-store"), // a shared phone must not keep it after the link ends
	}, s3.WithPresignExpires(ttl))
	if err != nil {
		return "", err
	}
	return out.URL, nil
}

func (s *S3) Exists(ctx context.Context, key string) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, quickCall)
	defer cancel()
	_, err := s.client.HeadObject(ctx, &s3.HeadObjectInput{Bucket: &s.bucket, Key: &key})
	if _, missing := errors.AsType[*types.NotFound](err); missing {
		return false, nil
	}
	return err == nil, err
}

func (s *S3) Download(ctx context.Context, key, path string) error {
	out, err := s.client.GetObject(ctx, &s3.GetObjectInput{Bucket: &s.bucket, Key: &key})
	if err != nil {
		return err
	}
	defer out.Body.Close()
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, out.Body)
	return errors.Join(err, f.Close())
}

func (s *S3) Upload(ctx context.Context, key, path, contentType string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = s.client.PutObject(ctx, &s3.PutObjectInput{Bucket: &s.bucket, Key: &key, Body: f, ContentType: &contentType})
	return err
}

// Put stores a small file while somebody waits.
func (s *S3) Put(ctx context.Context, key string, body []byte, contentType string) error {
	ctx, cancel := context.WithTimeout(ctx, quickCall)
	defer cancel()
	_, err := s.client.PutObject(ctx, &s3.PutObjectInput{Bucket: &s.bucket, Key: &key, Body: bytes.NewReader(body), ContentType: &contentType})
	return err
}

// DeletePrefix removes every file under prefix, and every unfinished upload,
// so no part of a deleted video stays behind.
func (s *S3) DeletePrefix(ctx context.Context, prefix string) error {
	uploads := s3.NewListMultipartUploadsPaginator(s.client, &s3.ListMultipartUploadsInput{Bucket: &s.bucket, Prefix: &prefix})
	for uploads.HasMorePages() {
		page, err := uploads.NextPage(ctx)
		if err != nil {
			return err
		}
		for _, u := range page.Uploads {
			_, err := s.client.AbortMultipartUpload(ctx, &s3.AbortMultipartUploadInput{Bucket: &s.bucket, Key: u.Key, UploadId: u.UploadId})
			if _, gone := errors.AsType[*types.NoSuchUpload](err); err != nil && !gone {
				return err
			}
		}
	}
	objects := s3.NewListObjectsV2Paginator(s.client, &s3.ListObjectsV2Input{Bucket: &s.bucket, Prefix: &prefix})
	for objects.HasMorePages() {
		page, err := objects.NextPage(ctx)
		if err != nil {
			return err
		}
		for _, o := range page.Contents {
			if _, err := s.client.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: &s.bucket, Key: o.Key}); err != nil {
				return err
			}
		}
	}
	return nil
}

// EnsureBucket is for development and tests. A real bucket is made by hand,
// private, with the same CORS rule: browsers upload straight to it, so it has
// to accept PUT from the website's origin.
func (s *S3) EnsureBucket(ctx context.Context, webOrigins ...string) error {
	if err := s.createBucket(ctx); err != nil || len(webOrigins) == 0 {
		return err
	}
	_, err := s.client.PutBucketCors(ctx, &s3.PutBucketCorsInput{Bucket: &s.bucket, CORSConfiguration: &types.CORSConfiguration{
		CORSRules: []types.CORSRule{{AllowedOrigins: webOrigins, AllowedMethods: []string{"PUT"}, AllowedHeaders: []string{"content-type"}}},
	}})
	return err
}

func (s *S3) createBucket(ctx context.Context) error {
	head := func() error {
		_, err := s.client.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: &s.bucket})
		return err
	}
	if head() == nil {
		return nil
	}
	_, err := s.client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: &s.bucket})
	if err != nil && head() == nil {
		return nil // someone else created it at the same moment
	}
	return err
}

// DropBucket is for tests: it removes the bucket and all it holds.
func (s *S3) DropBucket(ctx context.Context) error {
	if err := s.DeletePrefix(ctx, ""); err != nil {
		return err
	}
	_, err := s.client.DeleteBucket(ctx, &s3.DeleteBucketInput{Bucket: &s.bucket})
	return err
}
