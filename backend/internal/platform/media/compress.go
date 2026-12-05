package media

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const MaxImageDimension = 1920

// CompressImage принимает исходный поток изображения (JPG, PNG, WEBP),
// при необходимости пропорционально уменьшает разрешение до max(width, height) <= 1920
// и сжимает изображение в формат JPEG с качеством 80%.
// Если изображение не удаётся декодировать, возвращает исходные данные без ошибки (fall-back).
func CompressImage(r io.Reader, ext string) (io.Reader, int64, string, error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return nil, 0, ext, fmt.Errorf("ошибка чтения изображения: %w", err)
	}

	srcImg, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		// Не удалось распарсить картинку — отдаём как есть (fallback)
		slog.Warn("не удалось декодировать изображение для сжатия, используется оригинал", "ext", ext, "error", err)
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}

	bounds := srcImg.Bounds()
	w, h := bounds.Dx(), bounds.Dy()

	var dstImg image.Image = srcImg

	// Ресайз, если картинка больше MaxImageDimension по любой стороне
	if w > MaxImageDimension || h > MaxImageDimension {
		var newW, newH int
		if w >= h {
			newW = MaxImageDimension
			newH = (h * MaxImageDimension) / w
		} else {
			newH = MaxImageDimension
			newW = (w * MaxImageDimension) / h
		}
		if newW < 1 {
			newW = 1
		}
		if newH < 1 {
			newH = 1
		}

		dst := image.NewRGBA(image.Rect(0, 0, newW, newH))
		draw.BiLinear.Scale(dst, dst.Bounds(), srcImg, bounds, draw.Over, nil)
		dstImg = dst
	}

	buf := new(bytes.Buffer)
	opts := &jpeg.Options{Quality: 80}
	if err := jpeg.Encode(buf, dstImg, opts); err != nil {
		slog.Warn("ошибка кодирования сжатого JPEG, используется оригинал", "error", err)
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}

	// Сжатый результат отдаём как .jpg (или переданное расширение, если оно jpg/jpeg)
	outExt := ".jpg"
	if ext == ".jpeg" {
		outExt = ".jpeg"
	}

	// Если сжатый файл вдруг оказался больше оригинала (редкий случай для tiny PNG), отдаём оригинал
	if buf.Len() >= len(data) {
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}

	return buf, int64(buf.Len()), outExt, nil
}

// CompressVideo принимает видеопоток (MP4, MOV, AVI). Если ffmpeg доступен в системе,
// сжимает видео в MP4 (H.264/AAC, CRF 28, max 1080p, faststart).
// В случае отсутствия ffmpeg или ошибки сжатия возвращает оригинал.
func CompressVideo(ctx context.Context, r io.Reader, ext string) (io.Reader, int64, string, error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return nil, 0, ext, fmt.Errorf("ошибка чтения видео: %w", err)
	}

	ffmpegPath, err := exec.LookPath("ffmpeg")
	if err != nil {
		slog.Warn("ffmpeg не найден в системе, видео сохраняется без сжатия", "ext", ext)
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}

	tmpDir, err := os.MkdirTemp("", "video_compress_*")
	if err != nil {
		slog.Warn("не удалось создать временную директорию для сжатия видео", "error", err)
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}
	defer func() { _ = os.RemoveAll(tmpDir) }()

	inputPath := filepath.Join(tmpDir, "input"+ext)
	outputPath := filepath.Join(tmpDir, "output.mp4")

	if err := os.WriteFile(inputPath, data, 0600); err != nil {
		slog.Warn("не удалось записать временный файл видео", "error", err)
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}

	// Запускаем ffmpeg: scale до max 1920 (сохраняя соотношение сторон), libx264 crf 28 preset veryfast
	cmd := exec.CommandContext(ctx, ffmpegPath,
		"-y",
		"-threads", "0",
		"-i", inputPath,
		"-vf", "scale='min(1920,iw)':-2",
		"-c:v", "libx264",
		"-crf", "28",
		"-preset", "veryfast",
		"-c:a", "aac",
		"-b:a", "128k",
		"-movflags", "+faststart",
		outputPath,
	)

	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		slog.Warn("ошибка выполнения ffmpeg при сжатии видео, используется оригинал",
			"error", err,
			"stderr", strings.TrimSpace(stderr.String()),
		)
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}

	compressedData, err := os.ReadFile(outputPath)
	if err != nil {
		slog.Warn("не удалось прочитать сжатый файл видео", "error", err)
		return bytes.NewReader(data), int64(len(data)), ext, nil
	}

	// Если результат меньше оригинала — используем сжатый MP4
	if len(compressedData) < len(data) {
		return bytes.NewReader(compressedData), int64(len(compressedData)), ".mp4", nil
	}

	return bytes.NewReader(data), int64(len(data)), ext, nil
}
