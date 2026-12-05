package media

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"testing"
)

func TestCompressImage_JPEG(t *testing.T) {
	// Создаём тестовую картинку 100x100
	img := image.NewRGBA(image.Rect(0, 0, 100, 100))
	for x := 0; x < 100; x++ {
		for y := 0; y < 100; y++ {
			img.Set(x, y, color.RGBA{R: 255, G: 0, B: 0, A: 255})
		}
	}

	buf := new(bytes.Buffer)
	if err := jpeg.Encode(buf, img, &jpeg.Options{Quality: 100}); err != nil {
		t.Fatalf("failed to encode test jpeg: %v", err)
	}

	r, size, ext, err := CompressImage(buf, ".jpg")
	if err != nil {
		t.Fatalf("CompressImage error: %v", err)
	}

	if ext != ".jpg" {
		t.Errorf("expected ext .jpg, got %s", ext)
	}

	outData, err := io.ReadAll(r)
	if err != nil {
		t.Fatalf("failed to read compressed output: %v", err)
	}

	if int64(len(outData)) != size {
		t.Errorf("expected size %d, got %d", size, len(outData))
	}
}

func TestCompressImage_LargeImage(t *testing.T) {
	// Создаём большую картинку 2500x2000
	img := image.NewRGBA(image.Rect(0, 0, 2500, 2000))
	for x := 0; x < 100; x++ {
		img.Set(x, 0, color.RGBA{R: 0, G: 255, B: 0, A: 255})
	}

	buf := new(bytes.Buffer)
	if err := png.Encode(buf, img); err != nil {
		t.Fatalf("failed to encode test png: %v", err)
	}

	r, size, ext, err := CompressImage(buf, ".png")
	if err != nil {
		t.Fatalf("CompressImage error: %v", err)
	}

	if ext != ".jpg" {
		t.Errorf("expected output ext .jpg, got %s", ext)
	}

	outData, err := io.ReadAll(r)
	if err != nil {
		t.Fatalf("failed to read output: %v", err)
	}

	decoded, _, err := image.Decode(bytes.NewReader(outData))
	if err != nil {
		t.Fatalf("failed to decode resized image: %v", err)
	}

	bounds := decoded.Bounds()
	if bounds.Dx() > MaxImageDimension || bounds.Dy() > MaxImageDimension {
		t.Errorf("expected dimensions <= %d, got %dx%d", MaxImageDimension, bounds.Dx(), bounds.Dy())
	}

	if int64(len(outData)) != size {
		t.Errorf("expected size %d, got %d", size, len(outData))
	}
}

func TestCompressImage_InvalidData(t *testing.T) {
	invalidData := []byte("this is not an image")
	r, size, ext, err := CompressImage(bytes.NewReader(invalidData), ".png")
	if err != nil {
		t.Fatalf("unexpected error for invalid image data: %v", err)
	}
	outData, _ := io.ReadAll(r)
	if !bytes.Equal(outData, invalidData) {
		t.Errorf("expected fallback to original data")
	}
	if size != int64(len(invalidData)) || ext != ".png" {
		t.Errorf("expected original size and ext")
	}
}

func TestCompressVideo_FallbackWhenInvalid(t *testing.T) {
	invalidVideo := []byte("fake video content")
	r, size, ext, err := CompressVideo(context.Background(), bytes.NewReader(invalidVideo), ".mp4")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	outData, _ := io.ReadAll(r)
	if !bytes.Equal(outData, invalidVideo) {
		t.Errorf("expected fallback to original data when ffmpeg fails on invalid input")
	}
	if size != int64(len(invalidVideo)) || ext != ".mp4" {
		t.Errorf("expected original size %d and ext .mp4, got size %d, ext %s", len(invalidVideo), size, ext)
	}
}
