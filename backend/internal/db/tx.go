package db

import (
	"context"
	"errors"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const deadlock = "40P01"

// InTx runs fn in one transaction. The audit triggers record actor as the
// person behind every change in it; pass uuid.Nil() for background work.
//
// Lock order: phones, guardian requests, users, players' accounts, players, invitations. Should two transactions still wait
// for each other, PostgreSQL undoes one and fn runs again, so fn must do nothing
// outside the database that can't be repeated.
func InTx(ctx context.Context, pool *pgxpool.Pool, actor uuid.UUID, fn func(tx pgx.Tx, q *Queries) error) error {
	for try := 1; ; try++ {
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			q := New(tx)
			if actor != uuid.Nil() {
				if err := q.SetActor(ctx, actor.String()); err != nil {
					return err
				}
			}
			return fn(tx, q)
		})
		if e, ok := errors.AsType[*pgconn.PgError](err); ok && e.Code == deadlock && try < 3 {
			continue
		}
		return err
	}
}
