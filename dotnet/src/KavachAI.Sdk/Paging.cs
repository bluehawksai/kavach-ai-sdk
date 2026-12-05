using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;

namespace KavachAI.Sdk;

/// <summary>Cursor paging and webhook signature verification.</summary>
public static class Kavach
{
    /// <summary>
    /// Every item of a cursor-paged list, following <c>next_cursor</c> until it is null; an empty page is
    /// not the end. <paramref name="page"/> fetches one page for a cursor (null first):
    /// <c>await foreach (var p in Kavach.PaginateAsync(c => k.Projects.ListAsync(100, c)))</c>.
    /// </summary>
    public static IAsyncEnumerable<T> PaginateAsync<T>(Func<string?, Task<ListEnvelope<T>>> page, CancellationToken ct = default) =>
        PaginateAsync(page, p => p.Items, p => p.NextCursor, ct);

    /// <summary><see cref="PaginateAsync{T}(Func{string?, Task{ListEnvelope{T}}}, CancellationToken)"/> for any page shape,
    /// e.g. <c>WorkflowList</c> (items <c>p =&gt; p.Workflows</c>, next <c>p =&gt; p.NextCursor</c>).</summary>
    public static async IAsyncEnumerable<T> PaginateAsync<TPage, T>(Func<string?, Task<TPage>> page, Func<TPage, IEnumerable<T>?> items,
        Func<TPage, string?> next, [EnumeratorCancellation] CancellationToken ct = default)
    {
        string? cursor = null;
        do
        {
            ct.ThrowIfCancellationRequested();
            var p = await page(cursor).ConfigureAwait(false);
            foreach (var it in items(p) ?? Enumerable.Empty<T>()) yield return it;
            cursor = next(p);
        } while (!string.IsNullOrEmpty(cursor));
    }

    /// <summary>
    /// Verifies <c>X-Kavach-Signature: t=&lt;unix&gt;,v1=&lt;hex&gt;[,v1=&lt;hex&gt;...]</c>: HMAC-SHA256 of
    /// <c>"&lt;t&gt;." + rawBody</c> under the webhook's secret, compared in constant time; any v1 may match.
    /// <c>t</c> must be within <paramref name="tolerance"/> (default 300 s) of <paramref name="now"/> (default the clock).
    /// Pass the body exactly as received. Throws <see cref="KavachException"/> with code
    /// <c>invalid_signature_header</c>, <c>timestamp_out_of_tolerance</c> or <c>signature_mismatch</c>.
    /// </summary>
    public static void VerifyWebhookSignature(string secret, string header, byte[] rawBody, TimeSpan? tolerance = null, DateTimeOffset? now = null)
    {
        long? t = null;
        var sigs = new List<string>();
        foreach (var part in header.Split(','))
        {
            var kv = part.Trim().Split('=', 2);
            if (kv.Length < 2) continue;
            if (kv[0] == "t" && long.TryParse(kv[1], System.Globalization.NumberStyles.None, null, out var n)) t = n;
            else if (kv[0] == "v1") sigs.Add(kv[1]);
        }
        if (t is null || sigs.Count == 0) throw new KavachException("malformed X-Kavach-Signature header", null, "invalid_signature_header", null);
        var age = (now ?? DateTimeOffset.UtcNow).ToUnixTimeSeconds() - t.Value;
        if (Math.Abs(age) > (tolerance ?? TimeSpan.FromSeconds(300)).TotalSeconds)
            throw new KavachException("webhook timestamp outside the tolerance", null, "timestamp_out_of_tolerance", null);
        var msg = Encoding.UTF8.GetBytes($"{t}.").Concat(rawBody).ToArray();
        var want = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), msg);
        foreach (var s in sigs)
        {
            byte[] got;
            try { got = Convert.FromHexString(s); } catch (FormatException) { continue; }
            if (CryptographicOperations.FixedTimeEquals(got, want)) return;
        }
        throw new KavachException("no webhook signature matched", null, "signature_mismatch", null);
    }
}
