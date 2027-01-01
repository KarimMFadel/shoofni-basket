// Package photo turns a picture from a stranger's phone into two small JPEGs of ours.
package photo

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png"

	scale "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

var (
	ErrTooBig     = errors.New("the picture has too many pixels")
	ErrUnreadable = errors.New("not a picture we can read")
)

// maxPixels is looked up before the picture is opened, as a small file can claim to be huge.
const maxPixels = 25_000_000

// maxSide, because shrinking works on whole rows and columns: a picture one pixel wide took gigabytes.
const maxSide = 10_000

// maxScans is for a JPEG, whose every scan goes over the whole picture again. Cameras write about ten.
const maxScans = 50

// Sizes are the longest sides of the copies.
var Sizes = map[string]int{"small": 320, "large": 1080}

// Prepare reads only JPEG, PNG and WebP. The copies hold nothing but pixels: no place, time or phone.
func Prepare(raw []byte) (map[string][]byte, error) {
	about, kind, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || about.Width <= 0 || about.Height <= 0 {
		return nil, ErrUnreadable
	}
	if int64(about.Width)*int64(about.Height) > maxPixels || max(about.Width, about.Height) > maxSide || kind == "jpeg" && bytes.Count(raw, []byte{0xFF, 0xDA}) > maxScans {
		return nil, ErrTooBig
	}
	full, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, ErrUnreadable
	}
	turn := orientation(raw)
	copies := map[string][]byte{}
	for name, side := range Sizes {
		var b bytes.Buffer
		if err := jpeg.Encode(&b, upright(shrink(full, side), turn), &jpeg.Options{Quality: 82}); err != nil {
			return nil, err
		}
		copies[name] = b.Bytes()
	}
	return copies, nil
}

// shrink never enlarges. What is see-through becomes white.
func shrink(in image.Image, side int) *image.RGBA {
	w, h := in.Bounds().Dx(), in.Bounds().Dy()
	if long := max(w, h); long > side {
		w, h = max(1, w*side/long), max(1, h*side/long)
	}
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(out, out.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	scale.CatmullRom.Scale(out, out.Bounds(), in, in.Bounds(), draw.Over, nil)
	return out
}

// upright applies the turn that a phone only writes beside the pixels.
func upright(in *image.RGBA, turn int) *image.RGBA {
	if turn < 2 || turn > 8 {
		return in
	}
	w, h := in.Rect.Dx(), in.Rect.Dy()
	size := image.Rect(0, 0, w, h)
	if turn >= 5 {
		size = image.Rect(0, 0, h, w)
	}
	out := image.NewRGBA(size)
	for y := range h {
		for x := range w {
			left, up := w-1-x, h-1-y
			to := [9][2]int{2: {left, y}, 3: {left, up}, 4: {x, up}, 5: {y, x}, 6: {up, x}, 7: {up, left}, 8: {y, left}}[turn]
			out.SetRGBA(to[0], to[1], in.RGBAAt(x, y))
		}
	}
	return out
}

// orientation reads one number from a JPEG's EXIF block: 1 to 8, or 0 without one.
func orientation(raw []byte) int {
	if len(raw) < 4 || raw[0] != 0xFF || raw[1] != 0xD8 {
		return 0
	}
	for at := 2; at+4 <= len(raw) && raw[at] == 0xFF; {
		kind, size := raw[at+1], int(binary.BigEndian.Uint16(raw[at+2:]))
		if kind == 0xDA || size < 2 || at+2+size > len(raw) {
			return 0
		}
		if body, ok := bytes.CutPrefix(raw[at+4:at+2+size], []byte("Exif\x00\x00")); ok && kind == 0xE1 {
			return orientationIn(body)
		}
		at += 2 + size
	}
	return 0
}

func orientationIn(tiff []byte) int {
	if len(tiff) < 8 {
		return 0
	}
	var order binary.ByteOrder = binary.LittleEndian
	if tiff[0] == 'M' {
		order = binary.BigEndian
	}
	at := int64(order.Uint32(tiff[4:]))
	if at+2 > int64(len(tiff)) {
		return 0
	}
	entries := tiff[at+2:]
	for range order.Uint16(tiff[at:]) {
		if len(entries) < 12 {
			return 0
		}
		if order.Uint16(entries) == 0x0112 {
			return int(order.Uint16(entries[8:]))
		}
		entries = entries[12:]
	}
	return 0
}
