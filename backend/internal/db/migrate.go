package db

import (
	"context"
	"embed"
	"io/fs"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
)

//go:embed migrations/*.sql
var migrations embed.FS

func ours(pool *pgxpool.Pool) (*goose.Provider, func() error, error) {
	files, err := fs.Sub(migrations, "migrations")
	if err != nil {
		return nil, nil, err
	}
	conn := stdlib.OpenDBFromPool(pool)
	p, err := goose.NewProvider(goose.DialectPostgres, conn, files)
	return p, conn.Close, err
}

// Behind says whether Migrate has something left to do.
func Behind(ctx context.Context, pool *pgxpool.Pool) (bool, error) {
	p, done, err := ours(pool)
	if err != nil {
		return false, err
	}
	defer done()
	if pending, err := p.HasPending(ctx); err != nil || pending {
		return pending, err
	}
	jobs, err := rivermigrate.New(riverpgxv5.New(pool), nil)
	if err != nil {
		return false, err
	}
	state, err := jobs.Validate(ctx, nil)
	if err != nil {
		return false, err
	}
	return !state.OK, nil
}

// Migrate brings our tables and River's job tables up to date.
func Migrate(ctx context.Context, pool *pgxpool.Pool) error {
	p, done, err := ours(pool)
	if err != nil {
		return err
	}
	defer done()
	if _, err := p.Up(ctx); err != nil {
		return err
	}
	jobs, err := rivermigrate.New(riverpgxv5.New(pool), nil)
	if err != nil {
		return err
	}
	_, err = jobs.Migrate(ctx, rivermigrate.DirectionUp, nil)
	return err
}
