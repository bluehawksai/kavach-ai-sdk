// Batch runner: runs one agent task per input line, with an idempotency key
// derived from the batch id and the line. Re-running the same batch after a
// crash never starts a run twice: the server replays finished requests.
//
// Usage: dotnet run -- BATCH_ID tasks.tsv     (each line: AGENT_ID<TAB>task)
// Reads KAVACH_API_KEY and KAVACH_BASE_URL.
using System.Security.Cryptography;
using System.Text;
using KavachAI.Sdk;

if (args.Length != 2)
{
    Console.Error.WriteLine("usage: BATCH_ID tasks.tsv");
    return 2;
}
var (batchId, file) = (args[0], args[1]);
var k = new KavachClient();
var counts = new Dictionary<string, int>();
var lineNo = 0;

foreach (var line in File.ReadLines(file))
{
    lineNo++;
    if (string.IsNullOrWhiteSpace(line) || line.StartsWith('#')) continue;
    var parts = line.Split('\t', 2);
    if (parts.Length != 2) { Report(lineNo, "invalid", "expected AGENT_ID<TAB>task"); continue; }
    var (agentId, task) = (parts[0].Trim(), parts[1].Trim());

    // Same batch + same line content = same key. A changed line gets a new key, never a conflict.
    var digest = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{agentId}\n{task}")))[..16].ToLowerInvariant();
    var key = $"{batchId}-{lineNo}-{digest}";
    try
    {
        var r = await k.Agents.RunAsync(agentId, new RunRequest(task), idempotencyKey: key);
        var replay = r.IdempotentReplay == true ? " (replayed)" : "";
        Report(lineNo, "ok", $"run {r.RunId} {r.StopReason}{replay}: {r.Answer}");
    }
    catch (ApprovalRequiredException e) { Report(lineNo, "needs_approval", $"approval {e.ApprovalId}; approve it, then run the batch again"); }
    catch (PermissionDeniedException e) { Report(lineNo, "denied", $"rule {e.RuleId}: {e.Message}"); }
    catch (ConflictException e) { Report(lineNo, "conflict", $"{e.Code}: {e.Message}"); }
    catch (KavachException e) when (e is not AuthenticationException) { Report(lineNo, "failed", $"{e.Status} {e.Code}: {e.Message}"); }
}

Console.WriteLine("summary: " + string.Join(", ", counts.OrderBy(c => c.Key).Select(c => $"{c.Key}={c.Value}")));
return counts.Keys.Any(s => s != "ok") ? 1 : 0;

void Report(int n, string status, string detail)
{
    counts[status] = counts.GetValueOrDefault(status) + 1;
    Console.WriteLine($"line {n,3} {status,-14} {detail}");
}
