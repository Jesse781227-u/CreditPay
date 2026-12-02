import type { AuthUser } from "./config";

export type AppEnv = {
  Variables: {
    user: AuthUser;
    requestId: string;
  };
};

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}
