#include <iostream>
#include <sstream>
#include <fstream>
#include <vector>
#include <string>
#include <bitset>
using namespace std;

int regs[32] = {0};
unsigned char memory[4096];
void PrintRegs() {
    cout << "\n--- Registers ---" << endl;
    for(int i = 0; i < 32; i++)
        cout << "x" << i << " = " << regs[i] << endl;
}
void PrintMemory() {
    cout << "\n--- Memory Contents (non-zero only) ---" << endl;
    for (int i = 0; i < 4096; i++) {
        if (memory[i] != 0) {
            cout << "Address " << i << " : " << hex << (int)memory[i] << dec << endl;
        }
    }
    cout << "--------------------------------------" << endl;
}
string immlogic(int imm) {
    bitset<12> b(imm & 0xFFF);
    return b.to_string();
}
string immlogic20(int imm) {
    bitset<20> b(imm & 0xFFFFF);
    return b.to_string();
}


//R-Format
struct RType {
    string name;
    string opcode;
    string funct3;
    string funct7;
};

vector<RType> rTypeInstructions = {
    {"add","0110011","000","0000000"},
    {"sub","0110011","000","0100000"},
    {"sll","0110011","001","0000000"},
    {"slt","0110011","010","0000000"},
    {"sltu","0110011","011","0000000"},
    {"xor","0110011","100","0000000"},
    {"srl","0110011","101","0000000"},
    {"sra","0110011","101","0100000"},
    {"or","0110011","110","0000000"},
    {"and","0110011","111","0000000"}
};
void executeRFormat(const string &name, int rd, int rs1, int rs2){
    if(name == "add") regs[rd] = regs[rs1] + regs[rs2];
    else if(name == "sub") regs[rd] = regs[rs1] - regs[rs2];
    else if(name == "and") regs[rd] = regs[rs1] & regs[rs2];
    else if(name == "or") regs[rd] = regs[rs1] | regs[rs2];
    else if(name == "xor") regs[rd] = regs[rs1] ^ regs[rs2];
    else if(name == "sll") regs[rd] = regs[rs1] << regs[rs2];
    else if(name == "srl") regs[rd] = ((unsigned int)regs[rs1]) >> regs[rs2];
    else if(name == "sra") regs[rd] = regs[rs1] >> regs[rs2];
    else if(name == "slt") regs[rd] = (regs[rs1] < regs[rs2]);
    else if(name == "sltu") regs[rd] = ((unsigned int)regs[rs1] < (unsigned int)regs[rs2]);

    cout << "[Execute Stage] : x" << rd << " = " << regs[rd]
         << " (x" << rs1 << "=" << regs[rs1] 
         << ", x" << rs2 << "=" << regs[rs2] << ")\n";
}


//I-Format
struct IType {
    string name;
    string opcode;
    string funct3;
};
vector<IType> iTypeInstructions = {
    {"addi","0010011","000"},
    {"slli","0010011","001"},
    {"slti","0010011","010"},
    {"sltiu","0010011","011"},
    {"xori","0010011","100"},
    {"srli","0010011","101"},
    {"srai","0010011","101"},
    {"ori","0010011","110"},
    {"andi","0010011","111"},
    {"lb","0000011","000"},
    {"lh","0000011","001"},
    {"lw","0000011","010"},
    {"lbu","0000011","100"},
    {"lhu","0000011","101"},
    {"jalr","1100111","000"}
};

void executeIFormat(const string &name, int rd, int rs1, int imm, int PC) {
    int addr = regs[rs1] + imm;

    memory[0] = 0x0F; memory[1] = 0x02; memory[2] = 0x0E; memory[3] = 0x0D;
    memory[4] = 0x05; memory[5] = 0x09; memory[6] = 0x07; memory[7] = 0x08;
    memory[8] = 0x01; memory[9] = 0x0A; memory[10] = 0x0B; memory[11] = 0x0C;

    if(name == "addi") regs[rd] = regs[rs1] + imm;
    else if(name == "andi") regs[rd] = regs[rs1] & imm;
    else if(name == "ori")  regs[rd] = regs[rs1] | imm;
    else if(name == "xori") regs[rd] = regs[rs1] ^ imm;
    else if(name == "slli") regs[rd] = regs[rs1] << imm;
    else if(name == "srli") regs[rd] = ((unsigned int)regs[rs1]) >> imm;
    else if(name == "srai") regs[rd] = regs[rs1] >> imm;
    else if(name == "slti") regs[rd] = (regs[rs1] < imm);
    else if(name == "sltiu") regs[rd] = ((unsigned int)regs[rs1] < (unsigned int)imm);
    else if(name == "lb") regs[rd] = (int8_t)memory[addr];
    else if(name == "lh") regs[rd] = (int16_t)(memory[addr] | (memory[addr+1]<<8));
    else if(name == "lw") regs[rd] = (int32_t)(memory[addr] | (memory[addr+1]<<8) | (memory[addr+2]<<16) | (memory[addr+3]<<24));
    else if(name == "lbu") regs[rd] = (uint8_t)memory[addr];
    else if(name == "lhu") regs[rd] = (uint16_t)(memory[addr] | (memory[addr+1]<<8));
    else if(name == "jalr") {
        regs[rd] = PC + 4;        // return address saved in register rd.  
        int targetPC = (regs[rs1] + imm) & ~1; //jump to the target address.
        cout << "[Execute Stage]: x" << rd << " = " << regs[rd] 
             << " (return address)\n"
             << "Jumping to PC = " << targetPC << endl;
    }

    cout << "[Execute Stage]: x" << rd << " = " << regs[rd] 
         << " (x" << rs1 << "=" << regs[rs1] << ", imm=" << imm << ")\n";
}

//S-Format
struct SType {
    string name;
    string opcode;
    string funct3;
};

vector<SType> sTypeInstructions = {
    {"sb","0100011","000"},
    {"sh","0100011","001"},
    {"sw","0100011","010"},
};
void executeSFormat(const string &name, int rs2, int rs1,int imm){
    int addr = regs[rs1] + imm;

    if (name == "sb") memory[addr] = regs[rs2] & 0xFF;
    else if (name == "sh") {
        memory[addr] = regs[rs2] & 0xFF;
        memory[addr+1] = (regs[rs2] >> 8) & 0xFF;
    }
    else if (name == "sw") {
        memory[addr] = regs[rs2] & 0xFF;
        memory[addr+1] = (regs[rs2] >> 8) & 0xFF;
        memory[addr+2] = (regs[rs2] >> 16) & 0xFF;
        memory[addr+3] = (regs[rs2] >> 24) & 0xFF;
    }
    cout << "[Execute Stage] : Stored x" << rs2 << " = " << regs[rs2]
         << " at memory address = " << addr << endl;
}

//U-Format
struct UType {
    string name;
    string opcode;
};

vector<UType> uTypeInstructions = {
    {"lui","0110111"},
    {"auipc","0010111"},
};
void executeUFormat(const string &name, int rd, int imm, int PC){
    if(name == "lui"){
        regs[rd] = imm << 12;
        cout << "[Execute Stage]: x" << rd << " = " << regs[rd] << endl;
    }
    else if(name == "auipc"){
        regs[rd] = PC + (imm << 12);
        cout << "[Execute Stage]: x" << rd << " = " << regs[rd]
        << " (PC + imm<<12)" << endl;
    }
}


// SB-Format
struct SBType {
    string name;
    string opcode;
    string funct3;
};

vector<SBType> sbTypeInstructions = {
    {"beq",  "1100011", "000"},
    {"bne",  "1100011", "001"},
    {"blt",  "1100011", "100"},
    {"bge",  "1100011", "101"},
    {"bltu", "1100011", "110"},
    {"bgeu", "1100011", "111"}
};
void executeSBFormat(const string &name, int rs1, int rs2,int imm, int &PC){
     bool takeBranch = false;

    if (name == "beq")  takeBranch = (regs[rs1] == regs[rs2]);
    else if (name == "bne")  takeBranch = (regs[rs1] != regs[rs2]);
    else if (name == "blt")  takeBranch = (regs[rs1] < regs[rs2]);
    else if (name == "bge")  takeBranch = (regs[rs1] >= regs[rs2]);
    else if (name == "bltu") takeBranch = ((unsigned)regs[rs1] < (unsigned)regs[rs2]);
    else if (name == "bgeu") takeBranch = ((unsigned)regs[rs1] >= (unsigned)regs[rs2]);

    if (takeBranch) {
        cout << "[Execute Stage]: Branch taken → PC = " << PC + imm << endl;
        PC += imm;
    } else {
        cout << "[Execute Stage]: Branch not taken" << endl;
        PC += 4;
    }
}

// UJ-Format
struct UJType {
    string name;
    string opcode;
};

vector<UJType> ujTypeInstructions = {
    {"jal", "1101111"} 
};

void executeUJFormat(const string &name, int rd, int imm, int &PC) {
    if (name == "jal") {
        regs[rd] = PC + 4;

        cout << "[Execute Stage]: x" << rd << " = " << regs[rd] 
             << " (return address)" << endl;
        cout << "Jumping to PC = " << PC + imm << endl;

        PC += imm;  // Jump to target offset (imm is signed)
    } else {
        cout << "[Execute Stage]: Unknown UJ instruction" << endl;
        PC += 4;
    }
}

void processInstruction(const string &line, int &PC) {
    cout << "[Fetch Stage]: " << line << endl;
    stringstream ss(line);
    string op;    
    ss >> op;

    if (op == "li") {
        string rd, imm;
        ss >> rd >> imm;
        int rdNum = stoi(rd.substr(1));
        regs[rdNum] = stoi(imm);
        cout << "[Execute Stage]: load x" << rdNum << " = " << regs[rdNum] << endl;
        PC += 4;
        cout << "----------------------------------------" << endl;
        return;
    }

    //R-Type
    for (auto &instr : rTypeInstructions) {
        if (instr.name == op) {
            string rd, rs1, rs2; ss >> rd >> rs1 >> rs2;
            int rdNum = stoi(rd.substr(1));
            int rs1Num = stoi(rs1.substr(1));
            int rs2Num = stoi(rs2.substr(1));

            cout << "[Decode Stage]: opcode=" << instr.opcode
                 << ", funct3=" << instr.funct3
                 << ", funct7=" << instr.funct7 << endl;

            executeRFormat(instr.name, rdNum, rs1Num, rs2Num);
            cout << "----------------------------------------" << endl;
            PC += 4;
            return;
        }
    }

    //I-Type
    for (auto &instr : iTypeInstructions) {
        if (instr.name == op) {
            string rd, rs1, imm;
            ss >> rd;

            int rdNum = stoi(rd.substr(1));
            int rs1Num, immNum;

            if(instr.name == "lb" || instr.name == "lh" || instr.name == "lw" ||
               instr.name == "lbu" || instr.name == "lhu" || instr.name == "jalr") {
                ss >> rs1;
                size_t pos1 = rs1.find('(');
                size_t pos2 = rs1.find(')');
                immNum = stoi(rs1.substr(0, pos1));
                string rs1Str = rs1.substr(pos1 + 1, pos2 - pos1 - 1);
                rs1Num = stoi(rs1Str.substr(1));
            } else {
                ss >> rs1 >> imm;
                rs1Num = stoi(rs1.substr(1));
                immNum = stoi(imm);
            }

            cout << "[Decode Stage]: opcode=" << instr.opcode
                 << ", funct3=" << instr.funct3
                 << ", imm=" << immlogic(immNum) << endl;

            executeIFormat(instr.name, rdNum, rs1Num, immNum, PC);
            cout << "----------------------------------------" << endl;
            PC += 4;
            return;
        }
    }

    //S-Type
    for (auto &inst : sTypeInstructions) {
        if (inst.name == op) {
            string rs2, offset; ss >> rs2 >> offset;
            int rs2Num = stoi(rs2.substr(1));
            size_t pos1 = offset.find('(');
            size_t pos2 = offset.find(')');
            int imm = stoi(offset.substr(0, pos1));
            string rs1Str = offset.substr(pos1 + 1, pos2 - pos1 - 1);
            int rs1Num = stoi(rs1Str.substr(1));

            cout << "[Decode Stage]: opcode=" << inst.opcode
                 << ", funct3=" << inst.funct3
                 << ", imm=" << immlogic(imm) << endl;

            executeSFormat(op, rs2Num, rs1Num, imm);
            cout << "----------------------------------------" << endl;
            PC += 4;
            return;
        }
    }

    //U-Type
    for (auto &inst : uTypeInstructions) {
        if (inst.name == op) {
            string rd, imm; ss >> rd >> imm;
            int rdNum = stoi(rd.substr(1));
            int immNum = stoi(imm);

            cout << "[Decode Stage]: opcode=" << inst.opcode
                 << ", imm=" << immlogic20(immNum) << endl;

            executeUFormat(op, rdNum, immNum, PC);
            cout << "----------------------------------------" << endl;
            PC += 4;
            return;
        }
    }

    //SB-Type
    for (auto &inst : sbTypeInstructions) {
        if (inst.name == op) {
            string rs1, rs2, immStr;
            ss >> rs1 >> rs2 >> immStr;

            int rs1Num = stoi(rs1.substr(1));
            int rs2Num = stoi(rs2.substr(1));
            int imm = stoi(immStr);

            cout << "[Decode Stage]: opcode=" << inst.opcode
                << ", funct3=" << inst.funct3
                << ", imm=" << imm << endl;

            executeSBFormat(inst.name, rs1Num, rs2Num, imm, PC);
            cout << "----------------------------------------" << endl;
            return;
        }
    }

    //UJ-Type
    for (auto &inst : ujTypeInstructions) {
        if (inst.name == op) {
            string rdStr, immStr;
            ss >> rdStr >> immStr;

            int rd = stoi(rdStr.substr(1));
            int imm = stoi(immStr);

            cout << "[Decode Stage]: opcode=" << inst.opcode
                << ", imm=" << imm << endl;

            executeUJFormat(inst.name, rd, imm, PC);
            cout << "----------------------------------------" << endl;
            return;
        }
    }


    cout << " Error: Unknown instruction '" << op << "'" << endl;
    cout << "----------------------------------------" << endl;
}

void runUnifiedSimulator(ifstream &file) {
    string line;
    int PC = 0;
    cout << "\n===== RISC-V Unified Simulation =====\n" << endl;

    while(getline(file, line)) {
        if (line.empty() || line[0] == '#') continue;
        processInstruction(line, PC);
    }

    PrintRegs();
    PrintMemory();
}

int main() {
    string filename;
    cout << "Enter filename (.asm): ";
    cin >> filename;

    ifstream file(filename);
    if(!file.is_open()) {
        cerr << "Error: can't open " << filename << endl;
        return 1;
    }

   runUnifiedSimulator(file);

    return 0;
}
