package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

var artifactID = regexp.MustCompile("^[A-Za-z0-9_-]{1,128}$")

const liveLimit = 8 << 20

// The only proxy route opened by this reader is the selected artifact's route.
func readLiveHTTP(stream io.ReadWriter, host, bearer, artifact, origin, relative string) (int, string, []byte, error) {
	fail := func(err error) (int, string, []byte, error) { return 0, "", nil, err }
	site, err := url.Parse(origin)
	if err != nil || site.Scheme != "http" || site.Host == "" || site.User != nil || site.RawQuery != "" || site.Fragment != "" || site.Path != "" ||
		!artifactID.MatchString(artifact) || strings.ContainsAny(host+bearer, "\r\n") {
		return fail(errors.New("invalid live artifact"))
	}
	resource, err := url.ParseRequestURI(relative)
	if err != nil || len(relative) > 8192 || !strings.HasPrefix(relative, "/") || strings.HasPrefix(relative, "//") || resource.IsAbs() || resource.Host != "" ||
		strings.ContainsAny(relative, "\r\n\\") {
		return fail(errors.New("invalid preview resource"))
	}
	target := site.ResolveReference(resource)
	if target.Scheme != site.Scheme || target.Host != site.Host {
		return fail(errors.New("preview origin changed"))
	}
	if _, err = fmt.Fprintf(stream, "CONNECT /v0/artifacts/%s/proxy HTTP/1.1\r\nHost: %s\r\nAuthorization: Bearer %s\r\n\r\n", artifact, host, bearer); err != nil {
		return fail(err)
	}
	reader := bufio.NewReader(stream)
	outer, err := http.ReadResponse(reader, &http.Request{Method: http.MethodConnect})
	if err != nil || outer.StatusCode != 200 {
		return fail(errors.New("artifact tunnel unavailable"))
	}
	req, err := http.NewRequest("GET", target.String(), nil)
	if err != nil {
		return fail(err)
	}
	req.Close = true
	req.Header.Set("Accept-Encoding", "identity")
	if err = req.WriteProxy(stream); err != nil {
		return fail(err)
	}
	resp, err := http.ReadResponse(reader, req)
	if err != nil {
		return fail(errors.New("invalid preview response"))
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 && resp.StatusCode < 400 {
		return fail(errors.New("preview redirects are not supported"))
	}
	if encoding := resp.Header.Get("Content-Encoding"); encoding != "" && encoding != "identity" {
		return fail(errors.New("unsupported preview content encoding"))
	}
	typ, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if err != nil {
		typ = "application/octet-stream"
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, liveLimit+1))
	if err != nil || len(data) > liveLimit {
		return fail(errors.New("preview resource exceeds 8 MiB or was incomplete"))
	}
	return resp.StatusCode, typ, data, nil
}
