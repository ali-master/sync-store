"use client";

import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
} from "fumadocs-ui/components/dialog/search";

/** Search the published index without sending a reader's query to the server. */
export function StaticSearch(props: SharedProps) {
  const search = useStaticSearch({ from: "/api/search.json" });
  return (
    <SearchDialog {...props} {...search}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList />
      </SearchDialogContent>
    </SearchDialog>
  );
}
