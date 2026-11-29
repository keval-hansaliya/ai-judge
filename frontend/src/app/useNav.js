import { useSearch } from 'wouter';

/** The current URL query as URLSearchParams. */
export function useQuery() {
  return new URLSearchParams(useSearch());
}
