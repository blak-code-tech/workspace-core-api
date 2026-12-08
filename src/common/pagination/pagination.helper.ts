import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  type PaginatedResponse,
} from './pagination.types';

type PagePosition = { createdAt: Date; id: string };
type Comparison = { lt: Date } | { gt: Date };
type IdComparison = { lt: string } | { gt: string };
type PageFilter = {
  id?: string;
  OR?: ({ createdAt: Comparison } | { createdAt: Date; id: IdComparison })[];
};
type Sort = 'asc' | 'desc';
type PageQuery = {
  filter: PageFilter;
  orderBy: [{ createdAt: Sort }, { id: Sort }];
  take: number;
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function invalidCursor(): BadRequestException {
  return new BadRequestException(
    'Invalid cursor. Restart pagination from the first page.',
  );
}

function decodeCursor(cursor: string): PagePosition | string {
  if (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(cursor)) {
    throw invalidCursor();
  }
  const bytes = Buffer.from(cursor, 'base64url');
  if (bytes.toString('base64url') !== cursor) {
    throw invalidCursor();
  }

  const decoded = bytes.toString('utf8');
  // The previous format was standard Base64 of the 36-character UUID.
  // Canonical UUIDs encode without padding or standard-Base64-only characters.
  if (uuid.test(decoded)) {
    return decoded;
  }

  const [version, timestamp, id, ...extra] = decoded.split('|');
  if (
    version !== '1' ||
    !uuid.test(id) ||
    extra.length ||
    !/^\d{4}-/.test(timestamp) ||
    timestamp.startsWith('0000-')
  ) {
    throw invalidCursor();
  }
  const createdAt = new Date(timestamp);
  if (
    !Number.isFinite(createdAt.getTime()) ||
    createdAt.toISOString() !== timestamp
  ) {
    throw invalidCursor();
  }

  return { createdAt, id };
}

function encodeCursor(position: PagePosition): string {
  const { createdAt, id } = position;
  return Buffer.from(`1|${createdAt.toISOString()}|${id}`).toString(
    'base64url',
  );
}

function relativeTo(position: PagePosition, ascending: boolean): PageFilter {
  const { createdAt, id } = position;
  return {
    OR: [
      { createdAt: ascending ? { gt: createdAt } : { lt: createdAt } },
      { createdAt, id: ascending ? { gt: id } : { lt: id } },
    ],
  };
}

export async function paginate<T extends PagePosition>(
  query: (args: PageQuery) => Promise<T[]>,
  cursor?: string,
  limit = DEFAULT_PAGE_SIZE,
  direction: 'forward' | 'backward' = 'forward',
): Promise<PaginatedResponse<T>> {
  const pageSize = Math.min(limit, MAX_PAGE_SIZE);
  const backward = direction === 'backward';
  const sort = backward ? 'asc' : 'desc';
  const orderBy: PageQuery['orderBy'] = [{ createdAt: sort }, { id: sort }];
  let anchor = cursor === undefined ? undefined : decodeCursor(cursor);
  if (typeof anchor === 'string') {
    const [record] = await query({ filter: { id: anchor }, orderBy, take: 1 });
    if (!record) {
      throw invalidCursor();
    }
    anchor = record;
  }

  const rows = await query({
    filter: anchor ? relativeTo(anchor, backward) : {},
    orderBy,
    take: pageSize + 1,
  });
  const hasMore = rows.length > pageSize;
  const data = rows.slice(0, pageSize);
  if (backward) {
    data.reverse();
  }

  const first = data[0];
  const last = data.at(-1);
  const oppositeEdge = backward ? last : first;
  let hasOppositePage = false;
  if (anchor && oppositeEdge) {
    const oppositeSort = backward ? 'desc' : 'asc';
    const matches = await query({
      filter: relativeTo(oppositeEdge, !backward),
      orderBy: [{ createdAt: oppositeSort }, { id: oppositeSort }],
      take: 1,
    });
    hasOppositePage = matches.length > 0;
  }

  return {
    data,
    pageInfo: {
      hasNextPage: backward ? hasOppositePage : hasMore,
      hasPreviousPage: backward ? hasMore : hasOppositePage,
      startCursor: first ? encodeCursor(first) : null,
      endCursor: last ? encodeCursor(last) : null,
    },
  };
}
