package api

import (
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
)

// website serves the built single-page site. An address that is not a file gets
// index.html, and the site's own router takes it from there.
func website(dir, videoOrigin string) (http.Handler, error) {
	root, err := os.OpenRoot(dir) // keeps links inside dir from pointing out of it
	if err != nil {
		return nil, fmt.Errorf("website: %w", err)
	}
	files := root.FS()
	if _, err := fs.Stat(files, "index.html"); err != nil {
		return nil, fmt.Errorf("website: %w", err)
	}
	policy := "default-src 'self'; img-src 'self' data:; media-src 'self' blob: " + videoOrigin +
		"; connect-src 'self' " + videoOrigin + "; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if belongsToAPI(r.URL.Path) {
			http.NotFound(w, r)
			return
		}
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		info, err := fs.Stat(files, name)
		isFile := err == nil && info.Mode().IsRegular()
		asset := strings.HasPrefix(name, "assets/")
		if asset && !isFile {
			http.NotFound(w, r)
			return
		}
		if !isFile {
			name = "index.html"
		}
		w.Header().Set("Content-Security-Policy", policy)
		w.Header().Set("Cache-Control", "no-cache")
		if asset {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable") // the names carry a hash
		}
		http.ServeFileFS(w, r, files, name)
	}), nil
}

// belongsToAPI keeps a mistyped API address from answering with a web page.
func belongsToAPI(p string) bool {
	for _, own := range []string{"/v1", "/docs", "/schemas", "/healthz"} {
		if p == own || strings.HasPrefix(p, own+"/") {
			return true
		}
	}
	return strings.HasPrefix(p, "/openapi")
}
