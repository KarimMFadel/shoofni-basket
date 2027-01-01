// Command scouting runs the backend: scouting serve | migrate | seed | openapi | enrol PHONE | reviewer PHONE NAME
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"scouting/internal/api"
	"scouting/internal/db"
	"scouting/internal/guardian"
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
		Dev: dev, MinAppVersion: env("MIN_APP_VERSION", "0.5.0"),
		// Karim's limit is 2 minutes for a player. 3 clips is a proposal waiting for Youssef.
		MaxClips: number("MAX_CLIPS", 3), MaxPlayerSeconds: number("MAX_PLAYER_SECONDS", 120),
		MaxUploadBytes: int64(number("MAX_UPLOAD_MB", 200)) << 20, ReplyHours: number("REPLY_HOURS", 72),
		// Many homes share one address on Egyptian mobile networks, so this is generous.
		CodesPerAddress: number("CODES_PER_ADDRESS", 60), BehindProxy: os.Getenv("BEHIND_PROXY") == "yes",
		// Karim was told that any adult can sign up, and hasn't decided. "no" lets every adult see the cards at once.
		AdultsNeedCheck: env("ADULTS_NEED_CHECK", "yes") != "no", CardsPerDay: number("CARDS_PER_DAY", 200),
		// "no" only until the website asks for them.
		TermsNeeded:       env("TERMS_NEEDED", "yes") != "no",
		SignUpsPerAddress: number("SIGNUPS_PER_ADDRESS", 20),
		// Proposals, not Karim's decisions.
		Guardian: guardian.Rules{
			WaitDays: number("GUARDIAN_WAIT_DAYS", 7), DeclinedDays: number("KEEP_DECLINED_DAYS", 90),
			PlayersEach: number("PLAYERS_PER_GUARDIAN", 4), PerRequest: 3, PerPhone: 3, PerPlayer: 6, NotMyChildMax: 2, ResendAfter: time.Hour,
			HeldDays: number("HELD_APPROVAL_DAYS", 30),
			// Placeholder. Karim and the lawyer decide.
			EndedDays: number("KEEP_ENDED_DAYS", 90),
			LinkKey:   []byte(env("LINK_KEY", "only for development")), PhoneKey: []byte(env("PHONE_KEY", "only for development")),
		},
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
	case "reviewer":
		if len(os.Args) != 4 {
			return errors.New("usage: scouting reviewer +201234567890 'the name'")
		}
		if err := api.NewReviewer(ctx, pool, os.Args[2], os.Args[3]); err != nil {
			return err
		}
		fmt.Println("Reviewer added. Now run: scouting enrol " + os.Args[2])
		return nil
	case "serve":
		return serve(ctx, log, cfg, pool)
	}
	return fmt.Errorf("unknown command %q", command)
}

func serve(ctx context.Context, log *slog.Logger, cfg api.Config, pool *pgxpool.Pool) error {
	cfg.WebOrigins = strings.Split(env("WEB_ORIGINS", "http://localhost:8080,http://localhost:5173"), ",")
	cfg.Guardian.Site = cfg.WebOrigins[0]
	if !cfg.Dev {
		if err := readyForPeople(cfg); err != nil {
			return err
		}
		return errors.New("there is no SMS or WhatsApp sender yet, so only APP_ENV=dev can run")
	}
	for _, program := range []string{"ffmpeg", "ffprobe"} {
		if _, err := exec.LookPath(program); err != nil {
			return fmt.Errorf("clips can't be prepared without FFmpeg: %w", err)
		}
	}
	if behind, err := db.Behind(ctx, pool); err != nil {
		return err
	} else if behind {
		return errors.New("the database is older than this program: run `scouting migrate` first")
	}
	if ahead, err := db.Ahead(ctx, pool); err != nil {
		return err
	} else if ahead {
		return errors.New("the database is newer than this program. Undo the newer migrations first, with the newer program's files; see docs/guide/settings.md")
	}
	// Before touching the work folder: another server that is still running uses it.
	port, err := net.Listen("tcp", env("LISTEN", ":8080"))
	if err != nil {
		return err
	}
	defer port.Close()
	workDir := env("WORK_DIR", filepath.Join(os.TempDir(), "scouting-clips"))
	if err := jobs.EmptyWorkDir(workDir); err != nil {
		return err
	}
	public, err := url.Parse(env("S3_PUBLIC_ENDPOINT", os.Getenv("S3_ENDPOINT")))
	if err != nil || public.Host == "" {
		return errors.New("S3_ENDPOINT must be a full address, such as http://localhost:8333")
	}
	cfg.WebDir, cfg.VideoOrigin = os.Getenv("WEB_DIR"), public.Scheme+"://"+public.Host
	store := storage.New(storage.Config{
		Endpoint: os.Getenv("S3_ENDPOINT"), PublicEndpoint: os.Getenv("S3_PUBLIC_ENDPOINT"), Region: env("S3_REGION", "auto"),
		Bucket: env("S3_BUCKET", "videos"), AccessKey: os.Getenv("S3_ACCESS_KEY"), SecretKey: os.Getenv("S3_SECRET_KEY"),
	})
	if err := store.EnsureBucket(ctx, cfg.WebOrigins...); err != nil {
		return fmt.Errorf("storage: %w", err)
	}
	if err := jobs.RenewLinks(ctx, pool, cfg.Guardian); err != nil {
		return fmt.Errorf("guardians' links: %w", err)
	}
	sender := logSender{log}
	work, err := jobs.New(jobs.Deps{
		Sender: sender, Guardian: cfg.Guardian,
		Pool: pool, Store: store, Log: log, MaxPlayerTime: time.Duration(cfg.MaxPlayerSeconds) * time.Second, WorkDir: workDir,
		// A year is a placeholder. Karim and the lawyer decide.
		KeepLinksDays: number("KEEP_LINKS_DAYS", 365),
	})
	if err != nil {
		return err
	}
	server, err := api.New(cfg, pool, store, work, sender, log)
	if err != nil {
		return err
	}
	// Jobs get their own context, so a stop lets the running one finish.
	if err := work.Start(context.WithoutCancel(ctx)); err != nil {
		return err
	}
	srv := &http.Server{
		Handler:           server,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 2 * time.Minute,
	}
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(port) }()
	log.Info("listening", "address", port.Addr().String())
	select {
	case err = <-failed:
	case <-ctx.Done():
	}
	end, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	err = errors.Join(err, srv.Shutdown(end))
	if work.Stop(end) == nil {
		return err
	}
	// A clip takes longer than we can wait. Stop it, which also removes its
	// files from this computer; it starts again with the server.
	end, cancel = context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return errors.Join(err, work.StopAndCancel(end))
}

// readyForPeople checks the settings that only matter outside development.
func readyForPeople(cfg api.Config) error {
	if len(cfg.Guardian.LinkKey) < 32 || len(cfg.Guardian.PhoneKey) < 32 || string(cfg.Guardian.LinkKey) == string(cfg.Guardian.PhoneKey) {
		return errors.New("LINK_KEY and PHONE_KEY must be two different secrets of 32 characters or more")
	}
	for _, origin := range cfg.WebOrigins {
		if u, err := url.Parse(origin); err != nil || u.Scheme != "https" || u.Host == "" {
			return fmt.Errorf("WEB_ORIGINS must hold https addresses: the guardians' links go there. This isn't one: %q", origin)
		}
	}
	return nil
}

// logSender stands in for SMS during development.
type logSender struct{ log *slog.Logger }

func (l logSender) SendCode(_ context.Context, purpose, phone, language, code string) error {
	l.log.Info("login code", "purpose", purpose, "phone", phone, "language", language, "code", code)
	return nil
}

func (l logSender) SendText(_ context.Context, phone, text string) error {
	l.log.Info("message", "phone", phone, "text", text)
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
