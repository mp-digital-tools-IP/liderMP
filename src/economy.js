export function calculateEconomy(e) {
  const n = Math.ceil(e.participants / 5),
    minimum = Math.ceil(e.participants / 6),
    dpo = ((e.participants * e.dpoRate) / 100) * e.dpoCost,
    merch = ((e.participants * e.merchRate) / 100) * e.merchCost,
    mentor = n * e.mentorHours * e.hourCost;
  return {
    n,
    minimum,
    dpo,
    merch,
    mentor,
    total: dpo + merch + mentor + e.digital + e.other,
  };
}
