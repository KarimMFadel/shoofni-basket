package db

import (
	"context"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// InTx runs fn in one transaction. The audit triggers record actor as the
// person behind every change in it; pass uuid.Nil() for background work.
func InTx(ctx context.Context, pool *pgxpool.Pool, actor uuid.UUID, fn func(tx pgx.Tx, q *Queries) error) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		q := New(tx)
		if actor != uuid.Nil() {
			if err := q.SetActor(ctx, actor.String()); err != nil {
				return err
			}
		}
		return fn(tx, q)
	})
}
