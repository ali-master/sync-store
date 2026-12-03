import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/lib/session";
import { useConsole } from "@/lib/console-actions";
import { Button } from "@/components/motion/button/base";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/motion/card";

type Failed = { id: string; attempt: number; failedAt: string };
export function QueueFailures({ path }: { path: string }) {
  const { request } = useConsole();
  const { sessionId } = useSession();
  const result = useQuery<Failed[]>({
    queryKey: ["console", sessionId, path],
    queryFn: ({ signal }) => request(path, "GET", undefined, undefined, signal),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Failed jobs</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button
          variant="outline"
          disabled={result.isFetching}
          onClick={() => void result.refetch()}
        >
          Refresh
        </Button>
        {result.error ? (
          <p role="alert">{result.error.message}</p>
        ) : result.isLoading ? (
          <p role="status">Loading jobs…</p>
        ) : result.data?.length ? (
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th>Job ID</th>
                <th>Attempts</th>
                <th>Failed at</th>
              </tr>
            </thead>
            <tbody>
              {result.data.map((job) => (
                <tr key={job.id}>
                  <td className="break-all">{job.id}</td>
                  <td>{job.attempt}</td>
                  <td>{new Date(job.failedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No failed jobs in this queue.</p>
        )}
      </CardContent>
    </Card>
  );
}
