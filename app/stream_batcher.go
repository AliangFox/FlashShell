package app

import (
	"sync"
	"time"
)

const (
	shellDataBatchWindow   = 8 * time.Millisecond
	shellDataBatchMaxBytes = 32 * 1024
)

// shellDataBatcher 将高频 SSH 终端字节块按会话在短时间窗内合并，
// 显著减少 Wails EventsEmit（JSON + evaluateJavaScript）跨进程调用次数，同时保持低于单帧（16.6ms）的交互延迟。
type shellDataBatcher struct {
	mu      sync.Mutex
	closed  bool
	window  time.Duration
	maxSize int
	emit    func(machineName string, data []byte)
	entries map[string]*shellDataBatchEntry
}

type shellDataBatchEntry struct {
	buf   []byte
	timer *time.Timer
}

func newShellDataBatcher(window time.Duration, maxSize int, emit func(machineName string, data []byte)) *shellDataBatcher {
	if window <= 0 {
		window = shellDataBatchWindow
	}
	if maxSize <= 0 {
		maxSize = shellDataBatchMaxBytes
	}
	return &shellDataBatcher{
		window:  window,
		maxSize: maxSize,
		emit:    emit,
		entries: make(map[string]*shellDataBatchEntry),
	}
}

func (b *shellDataBatcher) Push(machineName string, data []byte) {
	if machineName == "" || len(data) == 0 {
		return
	}
	var toEmit []byte

	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		return
	}
	e := b.entries[machineName]
	if e == nil {
		e = &shellDataBatchEntry{}
		b.entries[machineName] = e
	}
	e.buf = append(e.buf, data...)
	if len(e.buf) >= b.maxSize {
		if e.timer != nil {
			e.timer.Stop()
			e.timer = nil
		}
		toEmit = e.buf
		e.buf = nil
		delete(b.entries, machineName)
	} else if e.timer == nil {
		name := machineName
		e.timer = time.AfterFunc(b.window, func() {
			b.Flush(name)
		})
	}
	b.mu.Unlock()

	if len(toEmit) > 0 && b.emit != nil {
		b.emit(machineName, toEmit)
	}
}

func (b *shellDataBatcher) Flush(machineName string) {
	if machineName == "" {
		return
	}
	var toEmit []byte
	b.mu.Lock()
	if e := b.entries[machineName]; e != nil {
		if e.timer != nil {
			e.timer.Stop()
			e.timer = nil
		}
		toEmit = e.buf
		e.buf = nil
		delete(b.entries, machineName)
	}
	b.mu.Unlock()

	if len(toEmit) > 0 && b.emit != nil {
		b.emit(machineName, toEmit)
	}
}

func (b *shellDataBatcher) Close() {
	b.mu.Lock()
	b.closed = true
	pending := make(map[string][]byte, len(b.entries))
	for name, e := range b.entries {
		if e.timer != nil {
			e.timer.Stop()
			e.timer = nil
		}
		if len(e.buf) > 0 {
			pending[name] = e.buf
		}
	}
	b.entries = make(map[string]*shellDataBatchEntry)
	b.mu.Unlock()

	if b.emit != nil {
		for name, buf := range pending {
			b.emit(name, buf)
		}
	}
}
