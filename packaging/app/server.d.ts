import { type Server } from "node:http";
export interface StaticServerOptions {
    root: string;
    port?: number;
    host?: string;
    /** Milliseconds of artificial origin latency for CSS/JS/images. */
    delayMs?: number;
}
export interface RunningServer {
    server: Server;
    port: number;
    close: () => Promise<void>;
}
export declare function startStaticServer(options: StaticServerOptions): Promise<RunningServer>;
