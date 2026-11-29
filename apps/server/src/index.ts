import { createApp } from "./app";

const PORT = Number(process.env.PORT ?? 8080);

createApp().listen(PORT, () => {
  console.log(`Pata Bolo listening on :${PORT}`);
});
