using System;
using System.IO;
using System.Reflection;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Diagnostics;
using Microsoft.Win32;

sealed class Setup : Form {
    static readonly Color Ink = Color.FromArgb(19,26,37), Panel = Color.FromArgb(30,40,55),
        Accent = Color.FromArgb(255,142,96), Muted = Color.FromArgb(176,193,215);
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
    readonly TextBox pathBox = new TextBox();
    readonly Button browse = new Button();
    readonly CheckBox shortcut = new CheckBox();
    readonly Button action = new Button(), cancel = new Button();
    readonly Label heading, detail;
    readonly bool remove;
    bool finished, running;
    int parent;

    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try {
#if SANDBOX
            if(args.Length==1 && args[0]=="--test"){
                using(var ui=new Setup(false,0)){
                    ui.StartPosition=FormStartPosition.Manual;
                    ui.Location=new Point(-10000,-10000);
                    ui.ShowInTaskbar=false;
                    ui.Show();
                    ui.Refresh();
                    using(var image=new Bitmap(ui.Width,ui.Height)){
                        ui.DrawToBitmap(image,new Rectangle(Point.Empty,ui.Size));
                        image.Save(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"setup.png"));
                    }
                }
                string custom=Destination(DefaultRoot+" custom path");
                Root=custom;
                Install(true);
                Root=InstalledFolder();
                if(Root!=custom || !OwnedLink(Start) || !OwnedLink(Desktop))return 5;
                File.WriteAllText(Path.Combine(Root,"keep.txt"),"unrelated");
                Install(false);
                using(var key=Registry.CurrentUser.OpenSubKey(Registration)){
                    if(key==null || (string)key.GetValue("DisplayVersion")!=VersionText || !File.Exists(Start) || File.Exists(Desktop))return 2;
                }
                if(!File.Exists(Exe) || !File.Exists(Uninstaller))return 3;
                Remove();
                if(File.Exists(Exe)||File.Exists(Start)||!File.Exists(Path.Combine(Root,"keep.txt")))return 4;
                File.Delete(Path.Combine(Root,"keep.txt"));
                Directory.Delete(Root);
                return 0;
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
    static void Install(bool desktop){
        CheckFolder();
        if((File.Exists(Start)&&!OwnedLink(Start))||(desktop&&File.Exists(Desktop)&&!OwnedLink(Desktop)))
            throw new IOException("A Branchline shortcut already points elsewhere. Rename it and try again.");
        Directory.CreateDirectory(Root);
        string stage=Path.Combine(Root,".install-"+Guid.NewGuid());
        Directory.CreateDirectory(stage);
        int installed=0;
        bool keepBackup=false;
        try {
            foreach(string file in Files){
                using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream(file))
                using(var output=File.Create(Path.Combine(stage,file)))input.CopyTo(output);
            }
            foreach(string file in Files){
                string dest=Path.Combine(Root,file), source=Path.Combine(stage,file);
                if(File.Exists(dest))File.Replace(source,dest,source+".old");
                else File.Move(source,dest);
                installed++;
            }
            Link(Start);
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
    Label Caption(string text,int x,int y,int w,int h,float size,Color color,bool bold){
        var label=new Label{Text=text,Bounds=new Rectangle(x,y,w,h),ForeColor=color,
            Font=new Font("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular),BackColor=Color.Transparent,UseMnemonic=false};
        Controls.Add(label);
        return label;
    }
    void Style(Button b,string label,int left,int width,bool primary){
        b.Text=label;
        b.Bounds=new Rectangle(left,364,width,42);
        b.FlatStyle=FlatStyle.Flat;
        b.FlatAppearance.BorderSize=0;
        b.Cursor=Cursors.Hand;
        b.Font=new Font("Segoe UI",10,FontStyle.Bold);
        b.BackColor=primary?Accent:Panel;
        b.ForeColor=primary?Ink:Color.White;
        Controls.Add(b);
    }
    Setup(bool uninstall,int pid){
        remove=uninstall;
        parent=pid;
        Text=remove?"Remove Branchline":"Branchline Setup";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ClientSize=new Size(680,434);
        BackColor=Ink;
        DoubleBuffered=true;
        FormBorderStyle=FormBorderStyle.FixedSingle;
        MaximizeBox=false;
        StartPosition=FormStartPosition.CenterScreen;
        bool upgrade=InstalledFolder()!=null||pid!=0;
        Caption("Branchline",34,26,204,38,19,Color.White,true);
        Caption("WINDOWS   /   x64     ·     v"+VersionText,36,72,278,22,9,Accent,true);
        heading=Caption(remove?"Remove Branchline?":upgrade?"Update Branchline":"Install Branchline",34,136,615,50,23,Color.White,true);
        detail=Caption(remove?"Remove the application and shortcuts. Your repositories, plans and settings will stay on this computer.":upgrade?"Updates use your installed folder. To move Branchline, uninstall it first and run setup again.":"Choose an empty folder for Branchline or keep the default location.",36,188,605,49,11,Muted,false);
        pathBox.Text=Root;
        pathBox.ReadOnly=remove||upgrade;
        pathBox.AccessibleName="Installation folder";
        pathBox.Font=new Font("Segoe UI",11);
        pathBox.BackColor=Panel;
        pathBox.ForeColor=Color.White;
        pathBox.BorderStyle=BorderStyle.FixedSingle;
        pathBox.Bounds=new Rectangle(39,249,pathBox.ReadOnly?604:487,30);
        Controls.Add(pathBox);
        Style(browse,"Browse…",538,105,false);
        browse.Top=242;
        browse.Visible=!pathBox.ReadOnly;
        browse.Click+=delegate{
            using(var picker=new FolderBrowserDialog()){
                picker.Description="Choose a location for the Branchline folder";
                if(Directory.Exists(pathBox.Text))picker.SelectedPath=pathBox.Text;
                if(picker.ShowDialog(this)!=DialogResult.OK)return;
                string dir=picker.SelectedPath;
                pathBox.Text=String.Equals(Path.GetFileName(dir),"Branchline",StringComparison.OrdinalIgnoreCase)?dir:Path.Combine(dir,"Branchline");
                pathBox.SelectionStart=pathBox.TextLength;
                pathBox.ScrollToCaret();
            }
        };
        shortcut.Text="Create a desktop shortcut";
        shortcut.Bounds=new Rectangle(39,291,340,30);
        shortcut.ForeColor=Color.White;
        shortcut.Font=new Font("Segoe UI",10);
        shortcut.Visible=!remove;
        shortcut.Checked=OwnedLink(Desktop);
        Controls.Add(shortcut);
        Style(cancel,"Cancel",389,100,false);
        Style(action,remove?"Remove":upgrade?"Update":"Install",501,141,true);
        AcceptButton=action;
        CancelButton=cancel;
        cancel.Click+=delegate{Close();};
        action.Click+=delegate{Run();};
        FormClosing+=delegate(object sender,FormClosingEventArgs e){e.Cancel=running;};
        if(pid!=0)Shown+=delegate{BeginInvoke(new Action(Run));};
    }
    void Run(){
        if(finished){
            if(!remove)Process.Start(Exe);
            Close();return;
        }
        running=true;
        action.Enabled=cancel.Enabled=shortcut.Enabled=false;
        heading.Text=remove?"Removing Branchline…":parent!=0?"Updating Branchline…":"Installing Branchline…";
        Refresh();
        try {
            Root=Destination(pathBox.Text);
            if(parent!=0)WaitForExit(parent);
            if(remove)Remove(); else Install(shortcut.Checked);
            finished=true;
            heading.Text=remove?"Branchline removed":"Branchline is ready";
            detail.Text=remove?"Your local work is still on this computer.":"Open Branchline to explore a repository or create your first plan.";
            action.Text=remove?"Done":"Launch";
            cancel.Visible=!remove;
            cancel.Text="Close";
            shortcut.Visible=false;
            pathBox.ReadOnly=true;
            pathBox.Visible=!remove;
            browse.Visible=false;
            if(parent!=0){running=false;Process.Start(Exe);Close();}
        } catch(Exception e){
            heading.Text="Setup needs attention";
            detail.Text=e.Message;
            action.Text="Retry";
        } finally { running=false;action.Enabled=cancel.Enabled=shortcut.Enabled=true; }
    }
    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);
        var g=e.Graphics;
        g.SmoothingMode=SmoothingMode.AntiAlias;
        using(var separator=new Pen(Panel)){
            g.DrawLine(separator,0,116,680,116);
            g.DrawLine(separator,0,340,680,340);
        }
        using(var trunk=new Pen(Accent,3))
        using(var branch=new Pen(Color.FromArgb(115,224,194),3)){
            g.DrawLine(trunk,332,69,685,69);
            g.DrawBezier(branch,404,69,436,69,432,33,470,33);
            g.DrawLine(branch,470,33,557,33);
            g.DrawBezier(branch,557,33,594,33,588,69,624,69);
            foreach(int x in new[]{332,404,510,624})g.FillEllipse(trunk.Brush,x-6,63,12,12);
            foreach(int x in new[]{470,557})g.FillEllipse(branch.Brush,x-6,27,12,12);
        }
    }
}
