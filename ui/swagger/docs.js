// Starts Swagger UI on the agent's OpenAPI document (../openapi.json, next to
// this page). "Try it out" calls go to this same agent, under whatever path
// prefix a reverse proxy put in front of it (the part of this page's path
// before /api/docs/). The token you authorize with stays in this tab only.
const prefix = location.pathname.replace(/\/api\/docs\/[^/]*$/, "");
fetch(new URL("../openapi.json", location.href))
  .then((r) => {
    if (!r.ok) throw new Error("openapi.json: HTTP " + r.status);
    return r.json();
  })
  .then((spec) => {
    spec.servers = [{ url: location.origin + prefix, description: "This agent" }];
    window.ui = SwaggerUIBundle({
      spec,
      dom_id: "#swagger-ui",
      deepLinking: true,
      persistAuthorization: false,
      displayRequestDuration: true,
      filter: true,
      docExpansion: "list",
      defaultModelsExpandDepth: 0,
      validatorUrl: null, // never send the document to swagger.io
    });
  })
  .catch((e) => {
    document.getElementById("swagger-ui").textContent = "Could not load the API document: " + e.message;
  });
