// A fact BellaClaw remembers about the account. learnedAt: epoch ms. isEssential: the assistant
// keeps it in mind in every turn, else it recalls it when a message is about it. x, y, z: its place
// in the cloud, centred on the origin
export type TFact = {
  id: number;
  text: string;
  learnedAt: number;
  isEssential: boolean;
  x: number;
  y: number;
  z: number;
};

// two related facts, by id
export type TFactLink = { source: number; target: number };

// the account's facts and the links between them
export type TFactCloud = { facts: TFact[]; links: TFactLink[] };
