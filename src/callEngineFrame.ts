import { connectCalls } from '@orkesio-labs/sdk-calls';
import wasmUrl from '@orkesio-labs/sdk-calls/app.wasm.gz?url';

/** Roda dentro do quadro invisível de uma linha: o motor guarda uma conexão por página, então cada número ganha a sua página. */
(window as unknown as { __openCalls: (getUrl: () => string | Promise<string>) => ReturnType<typeof connectCalls> }).__openCalls =
  getUrl => connectCalls({ getUrl, wasmUrl });
