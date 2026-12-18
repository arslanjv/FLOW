import app.flow.FlowFiles; import java.io.File;
public class T { static int f=0; static void ck(boolean b,String m){ System.out.println((b?"PASS ":"FAIL ")+m); if(!b) f++; }
 static boolean bad(Runnable r){ try{r.run();return false;}catch(RuntimeException e){return true;} }
 public static void main(String[] a) throws Exception {
  File d=new File("/tmp/ff/root"); FlowFiles ff=new FlowFiles(d);
  ff.write("notes/a.txt","héllo",false); ff.write("notes/a.txt"," world",true);
  ck(ff.read("notes/a.txt",0).equals("héllo world"),"write, append, read");
  ck(ff.list("").contains("notes/")&&ff.list("notes").contains("a.txt"),"list");
  for(String p:new String[]{"../x","a/../../x","/etc/passwd","","a/..\\..\\b"}){ boolean t=false; try{ff.resolve(p);}catch(Exception e){t=true;} ck(t,"refuses '"+p+"'"); }
  ck(ff.delete("notes/a.txt"),"delete");
  boolean t=false; try{ff.read("nope.txt",0);}catch(Exception e){t=true;} ck(t,"missing file errors");
  System.exit(f);
 } }
