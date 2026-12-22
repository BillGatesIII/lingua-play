import type { ColorId, PotId } from '../../games/colors/logic';
import type { Bi } from '../../shared/i18n';

export type QuestKind =
  | 'delivery'
  | 'treasure-hunt'
  | 'wild-chameleon'
  | 'village-mystery'
  | 'stepping-stones'
  | 'runaway-sign';

export interface QuestSpawnPoint {
  x: number;
  z: number;
}

export interface DeliveryQuest {
  kind: 'delivery';
  id: string;
  title: Bi;
  prompt: Bi;
  productEmoji: string;
  productName: Bi;
  qty: number;
  pickupSpot: QuestSpawnPoint;
  recipientVillagerId: string;
  recipientName: string;
}

export interface TreasureHuntQuest {
  kind: 'treasure-hunt';
  id: string;
  title: Bi;
  prompt: Bi;
  landmarkName: Bi;
  targetSpot: QuestSpawnPoint;
  rewardEmoji: string;
}

export interface WildChameleonQuest {
  kind: 'wild-chameleon';
  id: string;
  title: Bi;
  prompt: Bi;
  spot: QuestSpawnPoint;
  targetColor: ColorId;
  availablePots: PotId[];
}

export interface VillageMysteryQuest {
  kind: 'village-mystery';
  id: string;
  title: Bi;
  prompt: Bi;
  targetVillagerId: string;
  targetName: string;
}

export interface SteppingStonesQuest {
  kind: 'stepping-stones';
  id: string;
  title: Bi;
  prompt: Bi;
  spot: QuestSpawnPoint;
  sequence: (number | null)[];
  answer: number;
  choices: number[];
}

export interface RunawaySignQuest {
  kind: 'runaway-sign';
  id: string;
  title: Bi;
  prompt: Bi;
  spot: QuestSpawnPoint;
  wordEmoji: string;
  wordAnswer: string;
  wordEnglish: string;
  scrambledLetters: string[];
}

export type DynamicQuest =
  | DeliveryQuest
  | TreasureHuntQuest
  | WildChameleonQuest
  | VillageMysteryQuest
  | SteppingStonesQuest
  | RunawaySignQuest;
