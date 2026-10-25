export function buildPlanInviteMessage(link: string) {
  return `Help us decide our next plan! Vote here: ${link}\n\nTakes about 10 seconds. No account needed, and your budget stays private.`;
}

export function buildPlanReminderMessage(
  title: string,
  link: string,
  totalResponses: number,
  expectedParticipants: number | null,
) {
  if (!Number.isInteger(totalResponses) || totalResponses < 0) {
    throw new Error("Response count must be a non-negative integer.");
  }
  if (expectedParticipants == null) {
    return `${totalResponses} people have voted on ${title}. Vote here: ${link}`;
  }
  if (!Number.isInteger(expectedParticipants) || expectedParticipants < 0) {
    throw new Error("Expected participants must be a non-negative integer or null.");
  }
  const remaining = Math.max(0, expectedParticipants - totalResponses);
  return `${totalResponses} of ${expectedParticipants} people have voted on ${title}. We are waiting for ${remaining} more responses.\n\nVote here: ${link}`;
}

export function whatsappShareUrl(message: string) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
