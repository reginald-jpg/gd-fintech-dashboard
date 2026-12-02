import { matchCompanyToSector } from "../engine/companyMatchingEngine.js";

export async function classifyCompany(name: string) {
  const match = matchCompanyToSector(name);
  const sector = match.matchedSector;
  const amount = match.savings.amount;
  const band = amount >= 250_000 ? "High" : amount >= 180_000 ? "Medium" : "Low";

  return {
    company: name,
    matchedSector: sector?.name ?? "General Business",
    confidence: match.confidence,
    savings: {
      annualSavingsUsd: amount,
      savingsBand: band,
      narrative: match.savings.notes[0] ?? "Baseline savings estimate applied"
    },
    visibleFields: sector?.visibleFields ?? ["revenue", "employees"],
    trustFeatures: sector?.supportsBankingDemo
      ? ["kyc", "aml", "fraud-monitoring"]
      : ["basic-risk-checks"],
    riskModel: sector?.riskModel ?? "generic",
    supportsBankingDemo: Boolean(sector?.supportsBankingDemo),
    notes: match.notes.join(" ")
  };
}
