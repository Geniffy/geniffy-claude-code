import { ROUTES } from "./generated/routes.js";

// The name of the route a path belongs to, or null.
export function resolve(path) {
  for (const route of ROUTES) {
    const pattern = new RegExp(`^${route.path.replace(/:[a-z]+/g, "[^/]+")}$`);
    if (pattern.test(path)) return route.name;
  }
  return null;
}
