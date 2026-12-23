package main

import (
	"archive/zip"
	"bytes"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func sample(t *testing.T) []byte {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for n, s := range map[string]string{"index.html": "игра", "assets/gtasa/manifest.json": "{}"} {
		w, err := z.Create("Payload/Vexorium.app/www/" + n)
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(s))
	}
	z.Close()
	return b.Bytes()
}

func write(t *testing.T, d, n string, b []byte) {
	if err := os.WriteFile(filepath.Join(d, n), b, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestParts(t *testing.T) {
	d, b := t.TempDir(), sample(t)
	k := len(b) / 3
	write(t, d, "vex1.bin", b[:k])
	write(t, d, "vex2 (1).bin", b[k:2*k])
	write(t, d, "vex3.bin", b[2*k:])
	p, err := findPack(nil, t.TempDir(), d)
	if err != nil || p == nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	p.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	if w.Body.String() != "игра" {
		t.Fatal(w.Code, w.Body.String())
	}
	if err := p.saveIPA(); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(filepath.Join(d, "Vexorium.ipa")); !bytes.Equal(got, b) {
		t.Fatal("IPA отличается")
	}
}

func TestMissing(t *testing.T) {
	d, b := t.TempDir(), sample(t)
	k := len(b) / 3
	if p, err := findPack(nil, d); p != nil || err != nil {
		t.Fatal("пустая папка", p, err)
	}
	write(t, d, "vex1.bin", b[:k])
	write(t, d, "vex3.bin", b[2*k:])
	if _, err := findPack(nil, d); err == nil {
		t.Fatal("нет второй части")
	}
	write(t, d, "vex2.bin", b[k:2*k])
	os.Remove(filepath.Join(d, "vex3.bin"))
	if _, err := findPack(nil, d); err == nil {
		t.Fatal("нет последней части")
	}
}
