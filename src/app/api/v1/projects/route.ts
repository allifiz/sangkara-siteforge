import {
  checkOrigin,
  readProjectBody,
  respond,
} from "@/modules/dashboard/server";

export function GET(request: Request) {
  return respond((service) =>
    service.list(new URL(request.url).searchParams.get("cursor")),
  );
}

export function POST(request: Request) {
  return respond((service) => {
    checkOrigin(request);
    return service.create(() => readProjectBody(request));
  }, 201);
}
