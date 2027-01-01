package photo

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"
)

// picture is wide, with a red left half and a blue right one.
func picture(w, h int) *image.RGBA {
	p := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			c := color.RGBA{255, 0, 0, 255}
			if x >= w/2 {
				c = color.RGBA{0, 0, 255, 255}
			}
			p.SetRGBA(x, y, c)
		}
	}
	return p
}

func asJPEG(t *testing.T, p image.Image, turn uint16, note string) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, p, nil); err != nil {
		t.Fatal(err)
	}
	exif := append([]byte("Exif\x00\x00MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01"), byte(turn>>8), byte(turn), 0, 0)
	exif = append(exif, note...)
	head := binary.BigEndian.AppendUint16([]byte{0xFF, 0xD8, 0xFF, 0xE1}, uint16(len(exif)+2))
	return append(append(head, exif...), b.Bytes()[2:]...)
}

func TestPrepare(t *testing.T) {
	copies, err := Prepare(asJPEG(t, picture(3000, 1500), 6, "secret-place"))
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]image.Point{"large": {540, 1080}, "small": {160, 320}} {
		p, err := jpeg.Decode(bytes.NewReader(copies[name]))
		if err != nil {
			t.Fatal(err)
		}
		if p.Bounds().Size() != want {
			t.Errorf("%s: %v", name, p.Bounds())
		}
		// Turned a quarter to the right, the left side is on top.
		if r, _, b, _ := p.At(want.X/2, want.Y/4).RGBA(); r < b {
			t.Errorf("%s is the wrong way up", name)
		}
		if bytes.Contains(copies[name], []byte("secret")) || bytes.Contains(copies[name], []byte("Exif")) {
			t.Errorf("%s keeps what the phone wrote", name)
		}
	}
}

func TestEveryTurn(t *testing.T) {
	in := image.NewRGBA(image.Rect(0, 0, 3, 2)) // the corner that is top left when upright, by the EXIF table
	corner := map[int]image.Point{1: {0, 0}, 2: {2, 0}, 3: {2, 1}, 4: {0, 1}, 5: {0, 0}, 6: {0, 1}, 7: {2, 1}, 8: {2, 0}}
	for turn, from := range corner {
		clear(in.Pix)
		in.SetRGBA(from.X, from.Y, color.RGBA{9, 9, 9, 255})
		if out := upright(in, turn); out.RGBAAt(0, 0).R != 9 {
			t.Errorf("turn %d", turn)
		}
	}
}

func TestPicturesThatAreNone(t *testing.T) {
	var big bytes.Buffer
	if err := png.Encode(&big, image.NewGray(image.Rect(0, 0, 6000, 5000))); err != nil {
		t.Fatal(err)
	}
	if _, err := Prepare(big.Bytes()); !errors.Is(err, ErrTooBig) {
		t.Errorf("huge: %v", err)
	}
	whole := asJPEG(t, picture(50, 50), 1, "")
	for name, raw := range map[string][]byte{"empty": nil, "text": []byte("<svg onload=x>"), "gif": []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;"), "half": whole[:len(whole)/2]} {
		if _, err := Prepare(raw); !errors.Is(err, ErrUnreadable) {
			t.Errorf("%s: %v", name, err)
		}
	}
	for i := range whole { // no cut of the EXIF block may stop the program
		orientation(whole[:i])
	}
	if c, err := Prepare(asJPEG(t, picture(40, 20), 99, "")); err != nil || len(c) != 2 {
		t.Errorf("a turn that doesn't exist: %v", err)
	}
}
