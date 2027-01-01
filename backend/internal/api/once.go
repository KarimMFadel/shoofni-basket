package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"uuid"

	"scouting/internal/db"
)

// Once lets a client repeat a request whose answer got lost, without making a
// second card, clip, need, report or invitation.
type Once struct {
	Key string `header:"Idempotency-Key" format:"uuid" doc:"A new UUID for each thing to create. Repeat a request with the same one after a lost answer, and you get what the first one made. Kept for 7 days"`
}

// made finds what an earlier request with this key created, or returns nil and
// takes the key. A copy of the request running right now is waited for. in is the
// whole request: the same key can't stand for another one.
func (o Once) made(ctx context.Context, q *db.Queries, me uuid.UUID, operation string, in any) (*uuid.UUID, error) {
	if o.Key == "" {
		return nil, nil
	}
	key, err := uuid.Parse(o.Key)
	if err != nil {
		return nil, invalid("invalid_request", "Idempotency-Key must be a UUID")
	}
	// Everything but the header: the path and the body.
	content, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	hash := sha256.Sum256(content)
	taken, err := q.TakeKey(ctx, db.TakeKeyParams{UserID: me, Operation: operation, Key: key, Content: hash[:]})
	if err != nil || taken == 1 {
		return nil, err
	}
	row, err := q.MadeWithKey(ctx, db.MadeWithKeyParams{UserID: me, Operation: operation, Key: key})
	if err == nil && row.Content != nil && !bytes.Equal(row.Content, hash[:]) {
		return nil, conflict("key_reused", "this Idempotency-Key was used for something else; make a new one")
	}
	return row.EntityID, err
}

// keep remembers what the request created.
func (o Once) keep(ctx context.Context, q *db.Queries, me uuid.UUID, operation string, id uuid.UUID) error {
	if o.Key == "" {
		return nil
	}
	key, err := uuid.Parse(o.Key)
	if err != nil {
		return err
	}
	return q.FillKey(ctx, db.FillKeyParams{UserID: me, Operation: operation, Key: key, EntityID: id})
}
