using CFIT.AppLogger;
using CFIT.Installer.Tasks;
using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Threading.Tasks;

namespace Installer.Worker
{
    public class WorkerUlanziInstall : TaskWorker<Config>
    {
        private const string PluginFolderName = "com.ulanzi.pilotsdeck.ulanziPlugin";
        private readonly bool _remove;

        public WorkerUlanziInstall(Config config, bool remove = false)
            : base(config, remove ? "Ulanzi Plugin Removal" : "Ulanzi Plugin", remove ? "Removing the Ulanzi plugin ..." : "Installing the Ulanzi plugin ...")
        {
            _remove = remove;
            Model.DisplayCompleted = true;
            Model.DisplayInSummary = true;
        }

        protected override Task<bool> DoRun()
        {
            try
            {
                string destination = Config.UlanziPluginProductPath;

                if (_remove)
                {
                    if (Directory.Exists(destination))
                        Directory.Delete(destination, true);

                    Model.SetSuccess("The PilotsDeck Ulanzi plugin was removed.");
                    return Task.FromResult(true);
                }

                InstallPackage(destination);
                Model.SetSuccess($"PilotsDeck was installed for Ulanzi at '{destination}'. Restart Ulanzi Studio to load it.");
                return Task.FromResult(true);
            }
            catch (Exception ex)
            {
                Logger.LogException(ex);
                Model.SetError($"Could not install the PilotsDeck Ulanzi plugin: {ex.Message}");
                return Task.FromResult(false);
            }
        }

        private static void InstallPackage(string destination)
        {
            string pluginsDirectory = Path.GetDirectoryName(destination);
            Assembly assembly = Assembly.GetExecutingAssembly();
            string resourceName = assembly.GetManifestResourceNames()
                .SingleOrDefault(name => name.EndsWith(".UlanziPackage.zip", StringComparison.OrdinalIgnoreCase));
            if (resourceName == null)
                throw new FileNotFoundException("The Ulanzi package is not embedded in this installer. Run build-windows.ps1 before building the installer.");

            using (Stream packageStream = assembly.GetManifestResourceStream(resourceName))
            {
                if (packageStream == null)
                    throw new FileNotFoundException($"Could not open embedded installer resource '{resourceName}'.");

                using (ZipArchive archive = new ZipArchive(packageStream, ZipArchiveMode.Read))
                {
                    string[] requiredEntries =
                    {
                        $"{PluginFolderName}/manifest.json",
                        $"{PluginFolderName}/plugin/app.js",
                        $"{PluginFolderName}/runtime/PilotsDeck.exe",
                        $"{PluginFolderName}/node_modules/ws/package.json"
                    };
                    string[] entryNames = archive.Entries
                        .Select(entry => entry.FullName.Replace('\\', '/'))
                        .ToArray();

                    foreach (string requiredEntry in requiredEntries)
                    {
                        if (!entryNames.Contains(requiredEntry, StringComparer.OrdinalIgnoreCase))
                            throw new InvalidDataException($"The embedded Ulanzi package is missing '{requiredEntry}'.");
                    }

                    using (Stream manifestStream = archive.GetEntry($"{PluginFolderName}/manifest.json").Open())
                    using (StreamReader manifestReader = new StreamReader(manifestStream))
                    using (JsonDocument manifest = JsonDocument.Parse(manifestReader.ReadToEnd()))
                    {
                        JsonElement uuid;
                        if (!manifest.RootElement.TryGetProperty("UUID", out uuid)
                            || !string.Equals(uuid.GetString(), "com.ulanzi.ulanzistudio.pilotsdeck", StringComparison.Ordinal))
                        {
                            throw new InvalidDataException("The embedded package does not contain the expected PilotsDeck Ulanzi manifest.");
                        }
                    }

                    string fullPluginsDirectory = Path.GetFullPath(pluginsDirectory);
                    string fullPluginDirectory = Path.GetFullPath(destination);
                    string pluginPrefix = fullPluginDirectory + Path.DirectorySeparatorChar;
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        string entryName = entry.FullName.Replace('\\', '/');
                        string[] pathParts = entryName.Split('/');
                        if (pathParts.Length == 0
                            || !string.Equals(pathParts[0], PluginFolderName, StringComparison.OrdinalIgnoreCase)
                            || pathParts.Any(part => part == "..")
                            || Path.IsPathRooted(entryName))
                        {
                            throw new InvalidDataException($"The embedded Ulanzi package contains an unsafe path: '{entry.FullName}'.");
                        }

                        string entryPath = Path.GetFullPath(Path.Combine(
                            fullPluginsDirectory,
                            entryName.Replace('/', Path.DirectorySeparatorChar)));
                        if (!entryPath.Equals(fullPluginDirectory, StringComparison.OrdinalIgnoreCase)
                            && !entryPath.StartsWith(pluginPrefix, StringComparison.OrdinalIgnoreCase))
                        {
                            throw new InvalidDataException($"The embedded Ulanzi package contains an unsafe path: '{entry.FullName}'.");
                        }
                    }

                    Directory.CreateDirectory(fullPluginDirectory);
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        string entryName = entry.FullName.Replace('\\', '/');
                        string entryPath = Path.GetFullPath(Path.Combine(
                            fullPluginsDirectory,
                            entryName.Replace('/', Path.DirectorySeparatorChar)));

                        if (entry.Name.Length == 0
                            || entryName.EndsWith("/", StringComparison.Ordinal)
                            || string.Equals(entryName, PluginFolderName, StringComparison.OrdinalIgnoreCase))
                        {
                            Directory.CreateDirectory(entryPath);
                            continue;
                        }

                        if (File.Exists(entryPath) && IsUserData(entryName))
                            continue;

                        string parentDirectory = Path.GetDirectoryName(entryPath);
                        Directory.CreateDirectory(parentDirectory);
                        using (Stream source = entry.Open())
                        using (FileStream target = File.Create(entryPath))
                            source.CopyTo(target);
                    }
                }
            }
        }

        private static bool IsUserData(string entryName)
        {
            string path = entryName.Replace('\\', '/');
            return path.Equals($"{PluginFolderName}/runtime/PluginConfig.json", StringComparison.OrdinalIgnoreCase)
                || path.Equals($"{PluginFolderName}/runtime/ColorStore.json", StringComparison.OrdinalIgnoreCase)
                || path.StartsWith($"{PluginFolderName}/runtime/Profiles/", StringComparison.OrdinalIgnoreCase)
                || path.StartsWith($"{PluginFolderName}/runtime/Scripts/", StringComparison.OrdinalIgnoreCase)
                || path.StartsWith($"{PluginFolderName}/runtime/Images/", StringComparison.OrdinalIgnoreCase);
        }
    }
}
