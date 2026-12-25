/** The backend's configuration: environment variables, on Render or in .env locally. */
interface Env {
  DATABASE_URL?: string;
  RENDER_EXTERNAL_URL?: string; // set by Render
  PUBLIC_URL?: string; // where people open the dashboard
  CRON_SECRET?: string; // lets the Vercel cron start a schedule check
  [name: string]: string | undefined;
}
