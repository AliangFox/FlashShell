package app

import (
	"sync"
	"testing"
	"time"
)

func TestShellDataBatcherCoalescesAndFlushes(t *testing.T) {
	var mu sync.Mutex
	var emitted [][]byte
	done := make(chan struct{}, 2)

	b := newShellDataBatcher(15*time.Millisecond, 64, func(_ string, data []byte) {
		mu.Lock()
		emitted = append(emitted, append([]byte(nil), data...))
		mu.Unlock()
		select {
		case done <- struct{}{}:
		default:
		}
	})
	defer b.Close()

	b.Push("s1", []byte("hello "))
	b.Push("s1", []byte("world"))

	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for coalesced flush")
	}

	mu.Lock()
	if len(emitted) != 1 || string(emitted[0]) != "hello world" {
		t.Fatalf("unexpected coalesced payload: %q", emitted)
	}
	mu.Unlock()
}

func TestShellDataBatcherFlushesImmediatelyAtMaxSize(t *testing.T) {
	var got string
	b := newShellDataBatcher(time.Hour, 10, func(_ string, data []byte) {
		got += string(data)
	})
	defer b.Close()

	b.Push("s1", []byte("123456"))
	if got != "" {
		t.Fatalf("expected buffered before threshold, got %q", got)
	}
	b.Push("s1", []byte("7890"))
	if got != "1234567890" {
		t.Fatalf("expected immediate flush at maxSize, got %q", got)
	}
}
