package main

import (
	"net"
	"os"
	"strings"
	"testing"
)

// The fixture daemon and its development server must both be local and disposable.
func TestPublishedAgentVersion(t *testing.T) {
	socket := os.Getenv("HH_TEST_SOCKET")
	if socket == "" {
		t.Skip("run with a local fixture Happy Agent")
	}
	conn, err := net.Dial("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	status, mime, body, err := readLiveHTTP(conn, "localhost", os.Getenv("HH_TEST_TOKEN"), os.Getenv("HH_TEST_ARTIFACT"), "http://127.0.0.1:"+os.Getenv("HH_TEST_SITE"), "/")
	if err != nil || status != 200 || mime != "text/html" || !strings.Contains(string(body), "isolated development fixture") {
		t.Fatalf("published fixture: HTTP %d, %s, %v", status, mime, err)
	}
}
