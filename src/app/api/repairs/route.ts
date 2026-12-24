import { createRepairsRouteHandlers } from "@/modules/repairs/apiHandlers";

const handlers = createRepairsRouteHandlers();

export const GET = handlers.GET;
export const POST = handlers.POST;
export const PATCH = handlers.PATCH;
