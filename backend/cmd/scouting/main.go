// Command scouting runs the backend: scouting serve | migrate | seed | openapi | enrol PHONE
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"scouting/internal/api"
	"scouting/internal/db"
	"scouting/internal/jobs"
	"scouting/internal/seed"
	"scouting/internal/storage"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	command := "serve"
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	if err := run(ctx, log, command); err != nil {
		log.Error("stopped", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, log *slog.Logger, command string) error {
	dev := os.Getenv("APP_ENV") == "dev"
	cfg := api.Config{
		Dev: dev, MinAppVersion: env("MIN_APP_VERSION", "0.1.0"),
		// Karim's limit is 2 minutes for a player. 3 clips is a proposal waiting for Youssef.
		MaxClips: number("MAX_CLIPS", 3), MaxPlayerSeconds: number("MAX_PLAYER_SECONDS", 120),
		MaxUploadBytes: int64(number("MAX_UPLOAD_MB", 200)) << 20, ReplyHours: number("REPLY_HOURS", 72),
		// Many homes share one address on Egyptian mobile networks, so this is generous.
		CodesPerAddress: number("CODES_PER_ADDRESS", 60), BehindProxy: os.Getenv("BEHIND_PROXY") == "yes",
	}
	if command == "openapi" {
		server, err := api.New(cfg, nil, nil, nil, nil, log)
		if err != nil {
			return err
		}
		doc, err := server.OpenAPI()
		if err != nil {
			return err
		}
		_, err = os.Stdout.Write(doc)
		return err
	}

	pool, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer pool.Close()

	switch command {
	case "migrate":
		return db.Migrate(ctx, pool)
	case "seed":
		if !dev {
			return errors.New("seed adds made-up people, so it only runs with APP_ENV=dev")
		}
		return seed.Run(ctx, pool, os.Stdout)
	case "enrol":
		if len(os.Args) != 3 {
			return errors.New("usage: scouting enrol +201234567890")
		}
		code, err := api.NewPasskeyCode(ctx, pool, os.Args[2])
		if err != nil {
			return err
		}
		fmt.Printf("Code for adding a passkey, good for one hour: %s\n", code)
		return nil
	case "serve":
		return serve(ctx, log, cfg, pool)
	}
	return fmt.Errorf("unknown command %q", command)
}

func serve(ctx context.Context, log *slog.Logger, cfg api.Config, pool *pgxpool.Pool) error {
	if !cfg.Dev {
		return errors.New("there is no SMS or WhatsApp sender yet, so only APP_ENV=dev can run")
	}
	public, err := url.Parse(env("S3_PUBLIC_ENDPOINT", os.Getenv("S3_ENDPOINT")))
	if err != nil || public.Host == "" {
		return errors.New("S3_ENDPOINT must be a full address, such as http://localhost:8333")
	}
	cfg.WebDir, cfg.VideoOrigin = os.Getenv("WEB_DIR"), public.Scheme+"://"+public.Host
	cfg.WebOrigins = strings.Split(env("WEB_ORIGINS", "http://localhost:8080,http://localhost:5173"), ",")
	store := storage.New(storage.Config{
		Endpoint: os.Getenv("S3_ENDPOINT"), PublicEndpoint: os.Getenv("S3_PUBLIC_ENDPOINT"), Region: env("S3_REGION", "auto"),
		Bucket: env("S3_BUCKET", "videos"), AccessKey: os.Getenv("S3_ACCESS_KEY"), SecretKey: os.Getenv("S3_SECRET_KEY"),
	})
	if err := store.EnsureBucket(ctx, cfg.WebOrigins...); err != nil {
		return fmt.Errorf("storage: %w", err)
	}
	work, err := jobs.New(jobs.Deps{Pool: pool, Store: store, Log: log, MaxPlayerTime: time.Duration(cfg.MaxPlayerSeconds) * time.Second})
	if err != nil {
		return err
	}
	server, err := api.New(cfg, pool, store, work, logSender{log}, log)
	if err != nil {
		return err
	}
	// Jobs get their own context, so a stop lets the running one finish.
	if err := work.Start(context.WithoutCancel(ctx)); err != nil {
		return err
	}
	srv := &http.Server{
		Addr: env("LISTEN", ":8080"), Handler: server,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 2 * time.Minute,
	}
	failed := make(chan error, 1)
	go func() { failed <- srv.ListenAndServe() }()
	log.Info("listening", "address", srv.Addr)
	select {
	case err = <-failed:
	case <-ctx.Done():
	}
	end, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return errors.Join(err, srv.Shutdown(end), work.Stop(end))
}

// logSender stands in for SMS during development.
type logSender struct{ log *slog.Logger }

func (l logSender) SendCode(_ context.Context, phone, language, code string) error {
	l.log.Info("login code", "phone", phone, "language", language, "code", code)
	return nil
}

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func number(name string, fallback int) int {
	v := os.Getenv(name)
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 1 {
		slog.Error("setting must be a positive number", "name", name, "value", v)
		os.Exit(1)
	}
	return n
}
