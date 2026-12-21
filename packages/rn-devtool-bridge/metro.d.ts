export interface RnDevtoolMetroOptions {
  /** Dashboard port. Default 8098. */
  port?: number;
  /** Port the RN app's emitter connects to. Default 8099. */
  receiverPort?: number;
  /** Open the browser when the dashboard starts. Default true. */
  open?: boolean;
  /** Set false to never start the dashboard from Metro. */
  enabled?: boolean;
}

/** Returns the same Metro config; starts the dashboard as a side effect when Metro's dev server starts. */
export function withRnDevtool<T>(config: T, options?: RnDevtoolMetroOptions): T;
