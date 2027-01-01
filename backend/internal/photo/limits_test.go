package photo

import (
	"bytes"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"testing"
)

// Both are small files that cost gigabytes or half a minute to open.
func TestPicturesThatCostTooMuch(t *testing.T) {
	var thin, many bytes.Buffer
	if err := png.Encode(&thin, image.NewGray(image.Rect(0, 0, 1, maxSide+1))); err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(&many, image.NewGray(image.Rect(0, 0, 20, 20)), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := Prepare(many.Bytes()); err != nil {
		t.Fatal(err)
	}
	many.Write(bytes.Repeat([]byte{0xFF, 0xDA}, maxScans))
	for name, raw := range map[string][]byte{"one pixel wide": thin.Bytes(), "many scans": many.Bytes()} {
		if _, err := Prepare(raw); !errors.Is(err, ErrTooBig) {
			t.Errorf("%s: %v", name, err)
		}
	}
}
