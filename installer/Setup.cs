using System;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using System.Diagnostics;
using Microsoft.Win32;

sealed partial class Setup : Form {
    static readonly string VersionText = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
    static readonly string[] Files = {"Branchline.exe","Uninstall.exe","inter.LICENSE","mono.LICENSE","xterm.LICENSE","lucide.LICENSE"};
    static string Folder(Environment.SpecialFolder id) { return Environment.GetFolderPath(id); }
#if SANDBOX
    static readonly string DefaultRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"fixture");
    static readonly string Start = DefaultRoot+".start.lnk", Desktop = DefaultRoot+".desktop.lnk";
    const string Registration = @"Software\BranchlineInstallerTest\Fixture";
#else
    static readonly string DefaultRoot = Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData),@"Programs\Branchline");
    static readonly string Start = Path.Combine(Folder(Environment.SpecialFolder.Programs),"Branchline.lnk");
    static readonly string Desktop = Path.Combine(Folder(Environment.SpecialFolder.DesktopDirectory),"Branchline.lnk");
    const string Registration = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Branchline";
#endif
    static string Root = DefaultRoot;
    static string Exe { get { return Path.Combine(Root,"Branchline.exe"); } }
    static string Uninstaller { get { return Path.Combine(Root,"Uninstall.exe"); } }
    static string InstalledFolder(){
        using(var key=Registry.CurrentUser.OpenSubKey(Registration)){
            return key==null ? null : key.GetValue("InstallLocation") as string;
        }
    }
    static string Destination(string path){
        path=path.Trim();
        if(path.Length<3 || !Char.IsLetter(path[0]) || path[1]!=':' || path[2]!='\\')
            throw new IOException("Choose a local folder, for example D:\\Apps\\Branchline.");
        string full=Path.GetFullPath(path).TrimEnd('\\');
        if(full.Length<=3 || full.Length>180 || full.Contains("%") || full.EndsWith("."))
            throw new IOException("Choose a shorter application folder below the drive root.");
        return full;
    }
    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try {
#if SANDBOX
            if(args.Length==1 && args[0]=="--test"){
                Application.ThreadException+=delegate(object sender,System.Threading.ThreadExceptionEventArgs e){
                    Console.Error.WriteLine(e.Exception);
                    Environment.Exit(1);
                };
                return ExerciseWizard();
            }
#endif
            Root=Destination(InstalledFolder()??DefaultRoot);
#if UNINSTALL
            if(args.Length==0){
                string temp=Path.Combine(Path.GetTempPath(),"Branchline-Remove-"+Guid.NewGuid()+".exe");
                File.Copy(Application.ExecutablePath,temp);
                Process.Start(temp,"--remove "+Process.GetCurrentProcess().Id);
                return 0;
            }
            if(args.Length!=2 || args[0]!="--remove")return 1;
            WaitForExit(Int32.Parse(args[1]));
            Application.Run(new Setup(true,0));
#else
            int pid=0;
            if(args.Length!=0 && (args.Length!=2 || args[0]!="--update" || !Int32.TryParse(args[1],out pid) || pid<=0))return 1;
            Application.Run(new Setup(false,pid));
#endif
            return 0;
        } catch(Exception e) {
#if SANDBOX
            Console.Error.WriteLine(e);
#else
            MessageBox.Show(e.Message,"Branchline Setup",MessageBoxButtons.OK,MessageBoxIcon.Error);
#endif
            return 1;
        }
    }
    static void WaitForExit(int id){
        try { using(var process=Process.GetProcessById(id))
            if(!process.WaitForExit(15000))throw new IOException("Close Branchline and try again.");
        } catch(ArgumentException) { /* process already closed */ }
    }
    static void Link(string path){
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(path);
        link.TargetPath=Exe;
        link.WorkingDirectory=Root;
        link.IconLocation=Exe+",0";
        link.Save();
    }
    static bool OwnedLink(string path){
        if(!File.Exists(path))return false;
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        return String.Equals((string)shell.CreateShortcut(path).TargetPath,Exe,StringComparison.OrdinalIgnoreCase);
    }
    static void Unlink(string path){
        if(OwnedLink(path))File.Delete(path);
    }
    static void CheckFolder(){
        if(Directory.Exists(Root) && (File.GetAttributes(Root)&FileAttributes.ReparsePoint)!=0)
            throw new IOException("The installation folder cannot be a link.");
        using(var key=Registry.CurrentUser.OpenSubKey(Registration)){
            if(key==null || !String.Equals((string)key.GetValue("InstallLocation"),Root,StringComparison.OrdinalIgnoreCase)){
                if(Directory.Exists(Root) && Directory.GetFileSystemEntries(Root).Length!=0)
                    throw new IOException("Choose an empty folder or create a new Branchline folder.");
            }
        }
        if(File.Exists(Exe)){
            using(var stream=File.Open(Exe,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){}
        }
    }
    static void Install(bool menu, bool desktop, Action<int> progress){
        progress(0);
        CheckFolder();
        bool oldMenu=OwnedLink(Start), oldDesktop=OwnedLink(Desktop);
        if((menu&&File.Exists(Start)&&!oldMenu)||(desktop&&File.Exists(Desktop)&&!oldDesktop))
            throw new IOException("A Branchline shortcut already points elsewhere. Rename it and try again.");
        Directory.CreateDirectory(Root);
        string stage=Path.Combine(Root,".install-"+Guid.NewGuid());
        Directory.CreateDirectory(stage);
        int installed=0;
        bool keepBackup=false, linksStarted=false;
        try {
            progress(10);
            var assembly=Assembly.GetExecutingAssembly();
            long total=0, copied=0;
            foreach(string file in Files)
                using(var input=assembly.GetManifestResourceStream(file)) total+=input.Length;
            var buffer=new byte[262144];
            foreach(string file in Files){
                using(var input=assembly.GetManifestResourceStream(file))
                using(var output=File.Create(Path.Combine(stage,file))){
                    int count;
                    while((count=input.Read(buffer,0,buffer.Length))>0){
                        output.Write(buffer,0,count);
                        copied+=count;
                        progress(10+(int)(copied*70/total));
                    }
                }
            }
            // Stop accepting cancellation before replacing the installed files.
            progress(81);
            foreach(string file in Files){
                string dest=Path.Combine(Root,file), source=Path.Combine(stage,file);
                if(File.Exists(dest))File.Replace(source,dest,source+".old");
                else File.Move(source,dest);
                installed++;
            }
            progress(90);
            linksStarted=true;
            if(menu)Link(Start); else Unlink(Start);
            if(desktop)Link(Desktop); else Unlink(Desktop);
            using(var key=Registry.CurrentUser.CreateSubKey(Registration)){
                key.SetValue("DisplayName","Branchline");
                key.SetValue("DisplayVersion",VersionText);
                key.SetValue("DisplayIcon",Exe);
                key.SetValue("InstallLocation",Root);
                key.SetValue("UninstallString","\""+Uninstaller+"\"");
                key.SetValue("NoModify",1);
                key.SetValue("NoRepair",1);
            }
        } catch {
            keepBackup=true;
            for(int i=installed-1;i>=0;i--){
                string dest=Path.Combine(Root,Files[i]), old=Path.Combine(stage,Files[i]+".old");
                if(File.Exists(old))File.Replace(old,dest,null); else File.Delete(dest);
            }
            keepBackup=false;
            if(linksStarted){
                if(oldMenu)Link(Start); else Unlink(Start);
                if(oldDesktop)Link(Desktop); else Unlink(Desktop);
            }
            throw;
        } finally {
            if(!keepBackup){
                foreach(string file in Files){
                    File.Delete(Path.Combine(stage,file));
                    File.Delete(Path.Combine(stage,file+".old"));
                }
                Directory.Delete(stage);
            }
        }
    }
    static void Remove(){
        CheckFolder();
        foreach(string file in Files)File.Delete(Path.Combine(Root,file));
        Unlink(Start);
        Unlink(Desktop);
        Registry.CurrentUser.DeleteSubKey(Registration,false);
        if(Directory.Exists(Root)&&Directory.GetFileSystemEntries(Root).Length==0)Directory.Delete(Root);
    }
}
