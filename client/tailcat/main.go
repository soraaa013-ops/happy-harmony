//go:build js && wasm

// Expose the mobile Agent's HTTP protocol over an authenticated Tailcat stream.
package main

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"syscall/js"
	"time"

	"github.com/tailscale/tailcat"
	"tailscale.com/types/key"
)

func request(opts js.Value) (js.Value, error) {
	addr := opts.Get("address").String()
	port := opts.Get("port").Int()
	path := opts.Get("path").String()
	if addr == "" || port < 1 || port > 65535 || !strings.HasPrefix(path, "/v0/") {
		return js.Undefined(), errors.New("invalid Agent route")
	}
	body := opts.Get("body")
	size := body.Get("byteLength").Int()
	if size > 16<<20 {
		return js.Undefined(), errors.New("Agent request too large")
	}
	payload := make([]byte, size)
	js.CopyBytesToGo(payload, body)
	host := "server.tailcat:" + strconv.Itoa(port)
	req, err := http.NewRequest(opts.Get("method").String(), "http://"+host+path, bytes.NewReader(payload))
	if err != nil {
		return js.Undefined(), errors.New("invalid request")
	}
	headers := opts.Get("headers")
	for _, name := range []string{"content-type", "accept", "content-range", "range", "if-match", "if-none-match", "idempotency-key"} {
		value := headers.Get(name)
		if value.Type() == js.TypeString {
			req.Header.Set(name, value.String())
		}
	}
	req.Header.Set("Authorization", "Bearer "+opts.Get("bearer").String())
	req.Close = true
	ctx, cancel := context.WithTimeout(context.Background(), 65*time.Second)
	defer cancel()
	client := &tailcat.Client{Server: tailcat.Addr(addr), Key: key.NewNode()}
	defer client.Close()
	// A DERP connection can drop the first probe while its peer registers.
	for {
		probe, done := context.WithTimeout(ctx, 4*time.Second)
		_, err = client.Ping(probe)
		done()
		if err == nil {
			break
		}
		if ctx.Err() != nil {
			return js.Undefined(), errors.New("relay connection timed out")
		}
		time.Sleep(250 * time.Millisecond)
	}
	conn, err := client.DialTCPPort(ctx, uint16(port))
	if err != nil {
		return js.Undefined(), errors.New("could not connect to Agent")
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(65 * time.Second))
	if opts.Get("preview").Type() == js.TypeBoolean && opts.Get("preview").Bool() {
		status, mimeType, data, err := readLiveHTTP(conn, host, opts.Get("bearer").String(), opts.Get("artifact").String(),
			opts.Get("site").String(), opts.Get("resource").String())
		if err != nil {
			return js.Undefined(), err
		}
		result := toResult(status, data)
		result.Set("mime", mimeType)
		return result, nil
	}
	if err := req.Write(conn); err != nil {
		return js.Undefined(), errors.New("could not send request")
	}
	resp, err := http.ReadResponse(bufio.NewReader(conn), req)
	if err != nil {
		return js.Undefined(), errors.New("invalid Agent HTTP response")
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, (16<<20)+1))
	if err != nil || len(data) > 16<<20 {
		return js.Undefined(), errors.New("invalid Agent response body")
	}
	return toResult(resp.StatusCode, data), nil
}

func toResult(status int, data []byte) js.Value {
	result := js.Global().Get("Object").New()
	result.Set("status", status)
	buffer := js.Global().Get("Uint8Array").New(len(data))
	js.CopyBytesToJS(buffer, data)
	result.Set("bytes", buffer)
	return result
}

func main() {
	call := js.FuncOf(func(this js.Value, args []js.Value) any {
		opts := args[0]
		run := js.FuncOf(func(_ js.Value, callbacks []js.Value) any {
			resolve, reject := callbacks[0], callbacks[1]
			go func() {
				defer func() {
					if recover() != nil {
						reject.Invoke("invalid Agent request")
					}
				}()
				result, err := request(opts)
				if err != nil {
					reject.Invoke(fmt.Sprint(err))
					return
				}
				resolve.Invoke(result)
			}()
			return nil
		})
		promise := js.Global().Get("Promise").New(run)
		run.Release()
		return promise
	})
	js.Global().Set("happyTailcatRequest", call)
	select {}
}
