/*
 * What a request log line says. Fastify's default adds the caller's IP address,
 * which next to "POST /confessions" would tie an anonymous post to a person.
 */
export const logSerializers = {
  req: (request: { method: string; url: string }) => ({ method: request.method, url: request.url }),
};
