package handler

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"math/rand/v2"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"
)

type mockStorage struct {
	savedKey         string
	savedSize        int64
	savedContentType string
	savedData        []byte
}

func (m *mockStorage) Driver() string { return "mock" }
func (m *mockStorage) Ensure(ctx context.Context) error { return nil }
func (m *mockStorage) Delete(ctx context.Context, url string) error { return nil }
func (m *mockStorage) Save(ctx context.Context, key string, r io.Reader, size int64, contentType string) (string, error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return "", err
	}
	m.savedKey = key
	m.savedSize = size
	m.savedContentType = contentType
	m.savedData = data
	return "http://localhost:9000/bucket/" + key, nil
}

func newMultipartRequest(field, filename string, data []byte) (*http.Request, error) {
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)
	part, err := writer.CreateFormFile(field, filename)
	if err != nil {
		return nil, err
	}
	if _, err := part.Write(data); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	req := httptest.NewRequest(http.MethodPost, "/posts/create", body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	return req, nil
}

func TestSaveMediaFile_RejectsOver25MB(t *testing.T) {
	// Создаём данные размером 25 МБ + 1 байт с заголовком PNG
	oversize := make([]byte, maxSingleFileSize+1)
	copy(oversize, []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A})

	req, err := newMultipartRequest("image", "big.png", oversize)
	if err != nil {
		t.Fatalf("failed to create request: %v", err)
	}

	store := &mockStorage{}
	_, err = saveMediaFile(req, store, "image", 1, imageSpec)
	if err == nil {
		t.Fatal("expected error for file > 25MB, got nil")
	}
	if !strings.Contains(err.Error(), "25 МБ") {
		t.Errorf("expected 25 МБ error message, got: %v", err)
	}
}

func TestSaveMediaFile_CompressesImage(t *testing.T) {
	// Создаём картинку 2200x1200 с псевдослучайным рисунком и кодируем в JPEG с Quality 100
	img := image.NewRGBA(image.Rect(0, 0, 2200, 1200))
	rng := rand.New(rand.NewPCG(1, 2))
	for x := 0; x < 2200; x++ {
		for y := 0; y < 1200; y++ {
			img.SetRGBA(x, y, color.RGBA{
				R: uint8((x/16)*17 + rng.IntN(32)),
				G: uint8((y/16)*17 + rng.IntN(32)),
				B: uint8(((x+y)/32)*19 + rng.IntN(32)),
				A: 255,
			})
		}
	}
	origBuf := new(bytes.Buffer)
	if err := jpeg.Encode(origBuf, img, &jpeg.Options{Quality: 100}); err != nil {
		t.Fatalf("failed to encode jpeg: %v", err)
	}

	req, err := newMultipartRequest("image", "large.jpg", origBuf.Bytes())
	if err != nil {
		t.Fatalf("failed to create request: %v", err)
	}

	store := &mockStorage{}
	url, err := saveMediaFile(req, store, "image", 42, imageSpec)
	if err != nil {
		t.Fatalf("saveMediaFile error: %v", err)
	}

	if url == "" {
		t.Fatal("expected non-empty url")
	}
	if !strings.HasSuffix(store.savedKey, ".jpg") {
		t.Errorf("expected compressed image to be .jpg, got key: %s", store.savedKey)
	}
	if store.savedSize >= int64(origBuf.Len()) {
		t.Errorf("expected compressed size (%d) < original size (%d)", store.savedSize, origBuf.Len())
	}
}

func TestSaveMediaFile_CompressesRealVideoWithFFmpeg(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}

	// Генерируем короткое тестовое видео 2 сек через ffmpeg
	cmd := exec.Command("ffmpeg",
		"-f", "lavfi", "-i", "testsrc=duration=2:size=640x480:rate=30",
		"-c:v", "libx264", "-crf", "10", "-f", "mp4", "-movflags", "frag_keyframe+empty_moov", "pipe:1",
	)
	videoBytes, err := cmd.Output()
	if err != nil {
		t.Skipf("unable to generate sample video with ffmpeg: %v", err)
	}

	req, err := newMultipartRequest("video", "sample.mp4", videoBytes)
	if err != nil {
		t.Fatalf("failed to create request: %v", err)
	}

	store := &mockStorage{}
	url, err := saveMediaFile(req, store, "video", 99, videoSpec)
	if err != nil {
		t.Fatalf("saveMediaFile video error: %v", err)
	}

	if url == "" {
		t.Fatal("expected non-empty url")
	}
	if !strings.HasSuffix(store.savedKey, ".mp4") {
		t.Errorf("expected saved video ext .mp4, got: %s", store.savedKey)
	}
	if store.savedSize <= 0 {
		t.Errorf("expected positive saved size, got %d", store.savedSize)
	}
}
