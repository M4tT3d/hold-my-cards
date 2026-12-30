import { createServerFn } from "@tanstack/react-start";
import { getDashboardSummary } from "~/server/dashboard";

export const getDashboardSummaryFn = createServerFn({ method: "GET" }).handler(
  async () => getDashboardSummary(),
);
