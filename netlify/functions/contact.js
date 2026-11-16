// The SMTP function is retired. Run the durable Node workflow and proxy /api
// to it; ephemeral function storage cannot safely accept these inquiries.
export const handler = async () => ({
  statusCode: 503,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify({ error: 'service_unavailable' }),
});
