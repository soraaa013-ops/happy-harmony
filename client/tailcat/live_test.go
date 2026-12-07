package main

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestReadPublishedDevelopmentService(t *testing.T) {
	fixture := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.String() != "/assets/site.js?rev=1" || r.Header.Get("Authorization") != "" {
			t.Errorf("unexpected request to app")
		}
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		fmt.Fprint(w, "document.title='fixture'")
	}))
	defer fixture.Close()
	one, two := net.Pipe()
	defer one.Close()
	done := make(chan error, 1)
	go func() {
		defer two.Close()
		r := bufio.NewReader(two)
		outer, err := http.ReadRequest(r)
		if err != nil {
			done <- err
			return
		}
		if outer.Method != "CONNECT" || outer.RequestURI != "/v0/artifacts/report/proxy" || outer.Header.Get("Authorization") != "Bearer fixture" {
			done <- fmt.Errorf("wrong outer tunnel")
			return
		}
		fmt.Fprint(two, "HTTP/1.1 200 Connection Established\r\n\r\n")
		inner, err := http.ReadRequest(r)
		if err != nil {
			done <- err
			return
		}
		if inner.Method != "GET" || inner.RequestURI != fixture.URL+"/assets/site.js?rev=1" || inner.Header.Get("Authorization") != "" || inner.Header.Get("Cookie") != "" {
			done <- fmt.Errorf("wrong inner request")
			return
		}
		response, err := http.Get(fixture.URL + "/assets/site.js?rev=1")
		if err != nil {
			done <- err
			return
		}
		defer response.Body.Close()
		done <- response.Write(two)
	}()
	status, mime, data, err := readLiveHTTP(one, "server.tailcat:80", "fixture", "report", fixture.URL, "/assets/site.js?rev=1")
	if err != nil || status != 200 || mime != "text/javascript" || string(data) != "document.title='fixture'" {
		t.Fatalf("read failed: %v %v %s", err, status, mime)
	}
	if err = <-done; err != nil {
		t.Fatal(err)
	}
}

type forbidden struct{}

func (forbidden) Read([]byte) (int, error)  { return 0, io.EOF }
func (forbidden) Write([]byte) (int, error) { panic("rejected input reached tunnel") }
func TestRejectsUnpinnedRoutesBeforeOpeningTunnel(t *testing.T) {
	for _, c := range [][3]string{{"../../agents", "http://localhost:5173", "/"}, {"a", "http://localhost:5173", "//other.example/a"}, {"a", "http://u:p@localhost", "/"}, {"a", "http://localhost:5173", "http://other.invalid/a"}, {"a", "http://localhost:5173", "/x\\evil"}, {"a", "https://localhost:5173", "/"}} {
		_, _, _, err := readLiveHTTP(forbidden{}, "server.tailcat:80", "t", c[0], c[1], c[2])
		if err == nil {
			t.Fatal("unexpected accept")
		}
	}
}
