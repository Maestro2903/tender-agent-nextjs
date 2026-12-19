/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    user: string;
    role: import("./lib/auth").Role;
  }
}
