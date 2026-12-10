type LocalCredits = {
  developerName?: string;
  copyrightHolder?: string;
};

const localCredits = import.meta.glob<LocalCredits>("./aboutInfo.local.json", {
  eager: true,
  import: "default"
})["./aboutInfo.local.json"];

export const aboutInfo = {
  softwareName: "Mumi智能PDF阅读与批注软件",
  developerName: localCredits?.developerName ?? "",
  copyrightHolder: localCredits?.copyrightHolder ?? ""
};
