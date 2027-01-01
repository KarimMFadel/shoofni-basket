package api

import (
	"encoding/json"
	"strconv"

	"github.com/danielgtaylor/huma/v2"
)

// Weight is optional twice: null means not known, and an app that leaves it out doesn't know the
// field and must not erase it.
type Weight struct {
	Kg   *int32
	Sent bool
}

func (w *Weight) UnmarshalJSON(raw []byte) error {
	w.Sent = true
	return json.Unmarshal(raw, &w.Kg)
}

func (w Weight) MarshalJSON() ([]byte, error) {
	if w.Kg == nil {
		return []byte("null"), nil
	}
	return strconv.AppendInt(nil, int64(*w.Kg), 10), nil
}

// IsZero leaves an unknown weight out of an answer, as before.
func (w Weight) IsZero() bool { return w.Kg == nil && !w.Sent }

func (Weight) Schema(huma.Registry) *huma.Schema {
	least, most := 2.0, 250.0
	return &huma.Schema{Type: huma.TypeInteger, Format: "int32", Nullable: true, Minimum: &least, Maximum: &most,
		Description: "As the player or the guardian says it. null means not known. Left out of a change, it stays as it was"}
}
