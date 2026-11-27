using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace PantheonLauncher
{
    internal static class Program
    {
        private const int AppPort = 3456;
        private const int OllamaPort = 11434;
        private const string AppUrl = "http://localhost:3456";
        private const string DefaultOllamaModel = "qwen3:8b";

        [STAThread]
        private static int Main(string[] args)
        {
            bool serverOnly = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--server-only", StringComparison.OrdinalIgnoreCase))
                {
                    serverOnly = true;
                }
            }

            string launcherDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            DirectoryInfo parentDir = Directory.GetParent(launcherDir);
            string repoRoot = parentDir != null ? parentDir.FullName : launcherDir;
            string webDir = Path.Combine(repoRoot, "web");

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string appDataDir = Path.Combine(localAppData, "PantheonApp");
            string profileDir = Path.Combine(appDataDir, "Profile");
            string tokenPath = Path.Combine(appDataDir, "mobile-token.txt");

            try { Directory.CreateDirectory(appDataDir); } catch { }

            bool serverUp = IsTcpPortOpen("127.0.0.1", AppPort, 35);

            // Instant warm path: server is already listening -> launch app window immediately (<15 ms).
            if (serverUp && !serverOnly)
            {
                LaunchAppWindow(profileDir);
                EnsureOllamaAndWarmup(localAppData, true);
                return 0;
            }

            string mobileToken = EnsureMobileToken(tokenPath);

            // Cold path: start Next.js server and Ollama in parallel so neither blocks the other.
            if (!serverUp)
            {
                StartNextServer(webDir, mobileToken);
            }

            bool ollamaUp = IsTcpPortOpen("127.0.0.1", OllamaPort, 35);
            if (!ollamaUp)
            {
                StartOllama(localAppData);
            }

            // Wait with fast 25ms TCP polling until Next.js binds port 3456.
            if (!serverUp)
            {
                Stopwatch sw = Stopwatch.StartNew();
                while (sw.ElapsedMilliseconds < 15000)
                {
                    if (IsTcpPortOpen("127.0.0.1", AppPort, 30))
                    {
                        break;
                    }
                    Thread.Sleep(25);
                }
            }

            if (serverOnly)
            {
                // Background login startup: keep VRAM free (0 MB) until first use.
                return 0;
            }

            LaunchAppWindow(profileDir);
            EnsureOllamaAndWarmup(localAppData, true);
            return 0;
        }

        private static bool IsTcpPortOpen(string host, int port, int timeoutMs)
        {
            TcpClient client = null;
            try
            {
                client = new TcpClient();
                IAsyncResult ar = client.BeginConnect(host, port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(timeoutMs, false))
                {
                    return false;
                }
                client.EndConnect(ar);
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (client != null)
                {
                    try { client.Close(); } catch { }
                }
            }
        }

        private static string EnsureMobileToken(string tokenPath)
        {
            try
            {
                if (File.Exists(tokenPath))
                {
                    string existing = File.ReadAllText(tokenPath, Encoding.UTF8).Trim();
                    if (!string.IsNullOrEmpty(existing))
                    {
                        return existing;
                    }
                }
            }
            catch { }

            byte[] bytes = new byte[24];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                rng.GetBytes(bytes);
            }
            string token = Convert.ToBase64String(bytes)
                .Replace('+', '-')
                .Replace('/', '_')
                .Replace("=", "");

            try
            {
                File.WriteAllText(tokenPath, token, new UTF8Encoding(false));
            }
            catch { }

            return token;
        }

        private static string FindNodeExe()
        {
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs\\node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs\\nodejs\\node.exe")
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i])) return candidates[i];
            }
            return FindOnPath("node.exe");
        }

        private static string FindOllamaExe(string localAppData)
        {
            string localCand = Path.Combine(localAppData, "Programs\\Ollama\\ollama.exe");
            if (File.Exists(localCand)) return localCand;
            return FindOnPath("ollama.exe");
        }

        private static string FindBrowserExe(string localAppData)
        {
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string[] candidates = new string[]
            {
                Path.Combine(pf, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pf86, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(localAppData, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pf86, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf, "Microsoft\\Edge\\Application\\msedge.exe")
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }
            return null;
        }

        private static string FindOnPath(string exeName)
        {
            string pathEnv = Environment.GetEnvironmentVariable("PATH");
            if (string.IsNullOrEmpty(pathEnv)) return null;
            string[] parts = pathEnv.Split(';');
            for (int i = 0; i < parts.Length; i++)
            {
                string dir = parts[i].Trim().Trim('"');
                if (string.IsNullOrEmpty(dir)) continue;
                try
                {
                    string full = Path.Combine(dir, exeName);
                    if (File.Exists(full)) return full;
                }
                catch { }
            }
            return null;
        }

        private static void StartNextServer(string webDir, string mobileToken)
        {
            string nodeExe = FindNodeExe();
            if (string.IsNullOrEmpty(nodeExe)) return;
            string nextBin = Path.Combine(webDir, "node_modules\\next\\dist\\bin\\next");
            if (!File.Exists(nextBin)) return;

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = "\"" + nextBin + "\" start -H 0.0.0.0 -p " + AppPort;
            psi.WorkingDirectory = webDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            psi.EnvironmentVariables["NODE_ENV"] = "production";
            psi.EnvironmentVariables["LIBRARY_SOURCE"] = "local";
            psi.EnvironmentVariables["NEXT_TELEMETRY_DISABLED"] = "1";
            psi.EnvironmentVariables["PANTHEON_MOBILE_TOKEN"] = mobileToken;
            if (psi.EnvironmentVariables.ContainsKey("APP_PASSWORD"))
            {
                psi.EnvironmentVariables.Remove("APP_PASSWORD");
            }

            try { Process.Start(psi); } catch { }
        }

        private static void StartOllama(string localAppData)
        {
            string ollamaExe = FindOllamaExe(localAppData);
            if (string.IsNullOrEmpty(ollamaExe)) return;

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = ollamaExe;
            psi.Arguments = "serve";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            psi.EnvironmentVariables["OLLAMA_HOST"] = "127.0.0.1:" + OllamaPort;
            psi.EnvironmentVariables["OLLAMA_MAX_LOADED_MODELS"] = "1";
            psi.EnvironmentVariables["OLLAMA_CONTEXT_LENGTH"] = "8192";
            psi.EnvironmentVariables["OLLAMA_FLASH_ATTENTION"] = "1";
            psi.EnvironmentVariables["OLLAMA_KV_CACHE_TYPE"] = "q8_0";
            psi.EnvironmentVariables["OLLAMA_ORIGINS"] = "*";

            try { Process.Start(psi); } catch { }
        }

        private static void LaunchAppWindow(string profileDir)
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string browser = FindBrowserExe(localAppData);
            if (!string.IsNullOrEmpty(browser))
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = browser;
                psi.WorkingDirectory = Path.GetDirectoryName(browser);
                psi.Arguments = "--app=" + AppUrl
                    + " --user-data-dir=\"" + profileDir + "\""
                    + " --window-size=1320,860"
                    + " --no-first-run"
                    + " --no-default-browser-check";
                psi.UseShellExecute = false;
                try { Process.Start(psi); } catch { }
            }
            else
            {
                try { Process.Start(AppUrl); } catch { }
            }
        }

        private static void EnsureOllamaAndWarmup(string localAppData, bool warmModel)
        {
            try
            {
                if (!IsTcpPortOpen("127.0.0.1", OllamaPort, 35))
                {
                    StartOllama(localAppData);
                    Stopwatch sw = Stopwatch.StartNew();
                    while (sw.ElapsedMilliseconds < 5000)
                    {
                        if (IsTcpPortOpen("127.0.0.1", OllamaPort, 35)) break;
                        Thread.Sleep(50);
                    }
                }

                if (!warmModel || !IsTcpPortOpen("127.0.0.1", OllamaPort, 35))
                {
                    return;
                }

                // Only warm default Qwen 3.5 if no model is currently loaded in VRAM (never evict Gemma 4).
                string psBody = HttpRequest("GET", "http://127.0.0.1:" + OllamaPort + "/api/ps", null, 1500);
                if (psBody != null && psBody.IndexOf("\"models\":[]", StringComparison.Ordinal) < 0)
                {
                    return;
                }

                string payload = "{\"model\":\"" + DefaultOllamaModel + "\",\"keep_alive\":\"15m\"}";
                HttpRequest("POST", "http://127.0.0.1:" + OllamaPort + "/api/generate", payload, 30000);
            }
            catch { }
        }

        private static string HttpRequest(string method, string url, string jsonBody, int timeoutMs)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = method;
            req.Proxy = null; // Bypass Windows WPAD auto-proxy detection (saves ~2s per request).
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;

            if (jsonBody != null)
            {
                byte[] data = Encoding.UTF8.GetBytes(jsonBody);
                req.ContentType = "application/json";
                req.ContentLength = data.Length;
                using (Stream s = req.GetRequestStream())
                {
                    s.Write(data, 0, data.Length);
                }
            }

            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }
    }
}
