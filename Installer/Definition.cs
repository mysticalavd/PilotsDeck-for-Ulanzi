using CFIT.AppLogger;
using CFIT.AppTools;
using CFIT.Installer.Product;
using System;
using System.IO;
using System.Reflection;
namespace Installer
{
    public class Definition : ProductDefinition
    {
        public Config Config { get { return BaseConfig as Config; } }
        public WorkerManager WorkerManager { get { return BaseWorker as WorkerManager; } }

        public Definition(string[] args) : base(args)
        {

        }

        protected override void CreateConfig()
        {
            Config config = new Config();
            string executableName = Path.GetFileNameWithoutExtension(Assembly.GetExecutingAssembly().Location);
            config.InstallForUlanzi = executableName.StartsWith("PilotsDeck-Ulanzi-Installer", StringComparison.OrdinalIgnoreCase);
            BaseConfig = config;
        }

        protected override void CreateWorker()
        {
            BaseWorker = new WorkerManager(Config);
        }

        protected override void ParseArguments(string[] args)
        {
            base.ParseArguments(args);
            Config.InstallForUlanzi |= Sys.HasArgument(args, "--ulanzi");
            if (Config.InstallForUlanzi)
                Logger.Information("Installer was started in Ulanzi-only mode.");
            if (Sys.HasArgument(args, "--ignoremsfs20"))
            {
                Config.IgnoreMsfs2020 = true;
                Logger.Information("Installer was started with IgnoreMSFS (2020)");
            }
            if (Sys.HasArgument(args, "--ignoremsfs24"))
            {
                Config.IgnoreMsfs2024 = true;
                Logger.Information("Installer was started with IgnoreMSFS (2024)");
            }
        }

        protected override void CreateWindowBehavior()
        {
            base.CreateWindowBehavior();
            BaseBehavior.MaxTasksShown = 6;
            BaseBehavior.CheckRunning = false;
            BaseBehavior.ShowInstallationWarnings = false;
            BaseBehavior.WelcomeLogoWidth = 192;
            BaseBehavior.WelcomeLogoResource = "Payload/icon";
        }

        protected override void CreatePageWelcome()
        {
            PageBehaviors.Add(InstallerPages.WELCOME, new PageWelcomePilotsDeck(Config.InstallForUlanzi));
        }

        protected override void CreatePageConfig()
        {
            PageBehaviors.Add(InstallerPages.CONFIG, new ConfigPage());
        }
    }
}