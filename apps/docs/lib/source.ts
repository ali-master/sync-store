import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";
import { createOpenAPI } from "fumadocs-openapi/server";

const docs = defineDocs({ dir: "content/docs", docs: { async: false } });
export const openapi = createOpenAPI();

export const source = loader({
  baseUrl: "/docs",
  source: docs.toFumadocsSource(),
  plugins: [openapi.loaderPlugin()],
});
