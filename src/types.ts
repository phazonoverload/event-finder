export interface ActorInput {
  query?: string;
  type?: 'events' | 'cfps';
  dateFrom?: string;
  dateTo?: string;
  location?: string;
  maxResults?: number;
  openrouterApiKey?: string;
}

export interface RawEvent {
  name: string;
  date: number[];
  hyperlink: string;
  location: string;
  city: string;
  country: string;
  tags: string[];
  cfp: {
    link?: string;
    until?: string;
    untilDate?: number;
  };
  status: string;
  closedCaptions: boolean;
  scholarship: boolean;
  sponsoringBadge: boolean;
}

export interface RawCfp {
  link: string;
  until: string;
  untilDate: number;
  conf: {
    name: string;
    date: number[];
    hyperlink: string;
    status: string;
    location: string;
  };
}

export interface OutputEvent {
  name: string;
  type: 'event' | 'cfp';
  date: { start: string; end: string };
  location: { city: string; country: string };
  tags: string[];
  url: string;
  cfpDeadline: string | null;
  cfpUrl: string | null;
  relevanceScore: number;
  reason: string;
}
