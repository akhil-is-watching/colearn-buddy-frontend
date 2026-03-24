import { serve } from "bun";
import index from "./index.html";

/** Colearn API defaults to 3000 — dev UI uses 5173 to avoid EADDRINUSE. Set PORT or BUN_DEV_PORT to override. */
const port = Number(
  process.env.PORT ??
    process.env.BUN_DEV_PORT ??
    (process.env.NODE_ENV === "production" ? 3000 : 5173),
);

const server = serve({
  port,
  routes: {
    // Serve index.html for all unmatched routes.
    "/*": index,

    "/api/hello": {
      async GET(req) {
        return Response.json({
          message: "Hello, world!",
          method: "GET",
        });
      },
      async PUT(req) {
        return Response.json({
          message: "Hello, world!",
          method: "PUT",
        });
      },
    },

    "/api/hello/:name": async req => {
      const name = req.params.name;
      return Response.json({
        message: `Hello, ${name}!`,
      });
    },
  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
