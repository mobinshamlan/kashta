import { apiError } from "@/lib/http";
import { tripCalendar } from "@/lib/trip-calendar";

/** The plan as a calendar file. A real address (not a file made in the page) so phones open it in their calendar. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const ics = tripCalendar(url.searchParams, url.origin);
  if (!ics) return apiError("invalid_input", "Not a valid plan");
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="kashta.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
