package main

// Новая сборка из уже скачанной старой: www/delta.gz (tools/pc/delta.mjs) внутри exe хранит только отличия.

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"sort"
)

type delta struct {
	OldSize    int64      `json:"oldSize"`
	OldDir     int64      `json:"oldDir"`     // начало оглавления старого архива
	OldDirHash string     `json:"oldDirHash"` // в нём контрольные суммы всех файлов
	Size       int64      `json:"size"`
	Hash       string     `json:"hash"`
	Ops        [][2]int64 `json:"ops"`
	lit        []byte
}

func readDelta(b []byte) (*delta, error) {
	z, err := gzip.NewReader(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	raw, err := io.ReadAll(z)
	if err != nil {
		return nil, err
	}
	if len(raw) < 4 || int64(len(raw)) < 4+int64(binary.LittleEndian.Uint32(raw)) {
		return nil, errors.New("delta.gz повреждён")
	}
	n := 4 + int(binary.LittleEndian.Uint32(raw))
	d := &delta{lit: raw[n:]}
	return d, json.Unmarshal(raw[4:n], d)
}

func (d *delta) fits(src io.ReaderAt, size int64) bool {
	if size != d.OldSize || d.OldDir < 0 || d.OldDir > size {
		return false
	}
	h := sha256.New()
	_, err := io.Copy(h, io.NewSectionReader(src, d.OldDir, size-d.OldDir))
	return err == nil && hex.EncodeToString(h.Sum(nil)) == d.OldDirHash
}

// старый архив + отличия, видимые как новый архив
type patched struct {
	segs []seg
	size int64
}
type seg struct {
	at, n int64
	src   io.ReaderAt
	off   int64
}

func (d *delta) apply(old io.ReaderAt) (*patched, error) {
	p, l, lit := &patched{}, int64(0), bytes.NewReader(d.lit)
	for _, o := range d.Ops {
		s := seg{p.size, o[1], old, o[0]}
		if o[0] < 0 {
			s.src, s.off = lit, l
			l += o[1]
		}
		p.segs = append(p.segs, s)
		p.size += o[1]
	}
	if p.size != d.Size || l != int64(len(d.lit)) {
		return nil, errors.New("delta.gz повреждён")
	}
	return p, nil
}

func (p *patched) ReadAt(b []byte, off int64) (int, error) {
	n := 0
	for i := sort.Search(len(p.segs), func(i int) bool { return p.segs[i].at+p.segs[i].n > off }); i < len(p.segs) && len(b) > 0; i++ {
		s := p.segs[i]
		k := int(min(int64(len(b)), s.at+s.n-off))
		m, err := s.src.ReadAt(b[:k], s.off+off-s.at)
		n, off, b = n+m, off+int64(m), b[m:]
		if m < k {
			if err == nil || err == io.EOF {
				err = io.ErrUnexpectedEOF
			}
			return n, err
		}
	}
	if len(b) > 0 {
		return n, io.EOF
	}
	return n, nil
}
