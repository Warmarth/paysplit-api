"use client";
import useSWR, { SWRConfiguration } from "swr";
import { fetcher } from "./api";

export function useApi<T>(path: string | null, cfg?: SWRConfiguration) {
  return useSWR<T>(path, fetcher, { revalidateOnFocus: true, shouldRetryOnError: false, ...cfg });
}

export type Me = { id: string; email: string; first_name: string; last_name: string; role: "USER" | "ADMIN";
  email_verified_at: string | null; country: string | null; phone: string | null; expected_salary_day: number | null };
