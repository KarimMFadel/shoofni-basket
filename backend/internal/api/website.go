package api

import (
	"compress/gzip"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
)

// website serves the built single-page site. An address that is not a file gets
// index.html, and the site's own router takes it from there.
func website(dir, videoOrigin string) (http.Handler, error) {
	root, err := os.OpenRoot(dir) // keeps links inside dir from pointing out of it
	if err != nil {
		return nil, fmt.Errorf("website: %w", err)
	}
	files := root.FS()
	if _, err := fs.Stat(files, "index.html"); err != nil {
		return nil, fmt.Errorf("website: %w", err)
	}
	policy := "default-src 'self'; img-src 'self' data: blob: " + videoOrigin +
		"; media-src 'self' blob: " + videoOrigin +
		"; connect-src 'self' " + videoOrigin + "; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if belongsToAPI(r.URL.Path) {
			http.NotFound(w, r)
			return
		}
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		info, err := fs.Stat(files, name)
		isFile := err == nil && info.Mode().IsRegular()
		asset := strings.HasPrefix(name, "assets/")
		if asset && !isFile {
			http.NotFound(w, r)
			return
		}
		if !isFile {
			name = "index.html"
		}
		w.Header().Set("Content-Security-Policy", policy)
		w.Header().Set("Cache-Control", "no-cache")
		if asset {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable") // the names carry a hash
		}
		if compressible[path.Ext(name)] {
			w.Header().Set("Vary", "Accept-Encoding")
			if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
				r = r.Clone(r.Context())
				r.Header.Del("Range") // ranges would count compressed bytes
				w.Header().Set("Content-Encoding", "gzip")
				zw := &gzipWriter{ResponseWriter: w}
				defer zw.close()
				w = zw
			}
		}
		http.ServeFileFS(w, r, files, name)
	}), nil
}

// Pictures and fonts are compressed already.
var compressible = map[string]bool{".html": true, ".js": true, ".css": true, ".svg": true, ".json": true, ".txt": true, ".webmanifest": true}

// gzipWriter compresses a file as it is sent. An answer without a body, such as
// "not modified", passes through untouched.
type gzipWriter struct {
	http.ResponseWriter
	gz *gzip.Writer
}

func (w *gzipWriter) Write(b []byte) (int, error) {
	if w.gz == nil {
		w.gz = gzip.NewWriter(w.ResponseWriter)
	}
	return w.gz.Write(b)
}

func (w *gzipWriter) close() {
	if w.gz != nil {
		_ = w.gz.Close() // fails only when the visitor has gone
	}
}

// belongsToAPI keeps a mistyped API address from answering with a web page.
func belongsToAPI(p string) bool {
	for _, own := range []string{"/v1", "/docs", "/schemas", "/healthz"} {
		if p == own || strings.HasPrefix(p, own+"/") {
			return true
		}
	}
	return strings.HasPrefix(p, "/openapi")
}
