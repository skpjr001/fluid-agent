// Package ui holds the console's static files.
package ui

import "embed"

// FS holds index.html, app.js, app.css and the favicon.
//
//go:embed *.html *.js *.css *.svg
var FS embed.FS

// Swagger holds Swagger UI (swagger-ui-dist, see swagger/VERSION) and the
// page that starts it: served at /api/docs/ in the development environment
// only.
//
//go:embed swagger
var Swagger embed.FS
