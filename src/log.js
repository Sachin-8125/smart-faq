export function log(event, fields = {}) {
  if (process.env.LOG === "off") return;
  console.log(
    JSON.stringify({ ts: new Date().toISOString(), event, ...fields }),
  );
}